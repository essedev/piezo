"""The songs piezo comes with (docs/features/songs.md #Example songs): patches/songs at the repo
root (settings.songs_dir), finished arrangements of factory voices that a user copies to change
them, and that an MCP client reads to see how a song is written.

manifest.json lists them in order: title, what each is for ("video" or "loop"), the cues it is
built on. Each song is a file named after its id, holding the arguments of the MCP tool
create_song and not a song document: the notes are the whole of it, the voices stay ids, and a
better factory voice makes a better example.
"""

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.engine.catalog import Catalog, get_catalog
from app.library.factory import FactoryVoice, factory_voices
from app.songs.instrument import instrument_patch
from app.songs.schema import Song, Track, checked_song


class ExampleNotFound(Exception):
    """No example song has this id."""


@dataclass(frozen=True)
class ExampleSong:
    """A song of piezo's own, as it is written and as it is saved."""

    id: str
    title: str
    # By language: "en" for the MCP clients, both for the page.
    description: dict[str, str]
    # "video": an exact length with something on every cue; "loop": it starts over seamlessly.
    use: str
    # What lands where, as fit_tempo and render_song take it: [{time_s, kind, label}].
    cues: tuple[dict[str, Any], ...]
    # The arguments of create_song, title aside.
    arrangement: dict[str, Any]
    song: Song


def _track(given: dict[str, Any], voices: dict[str, FactoryVoice], catalog: Catalog) -> Track:
    voice = voices[given["voice"]]
    patch = instrument_patch(
        voice.patch,
        voice.name,
        voice.id,
        catalog,
        given.get("polyphony") or voice.polyphony,
        given.get("knobs"),
        given.get("space"),
    )
    rest = {k: v for k, v in given.items() if k not in ("voice", "polyphony", "knobs", "space")}
    return Track.model_validate({**rest, "patch": patch})


def load_example_songs(
    directory: Path, voices: dict[str, FactoryVoice], catalog: Catalog
) -> list[ExampleSong]:
    """Every song of a directory, in the manifest's order; it raises if one is broken."""
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    examples = []
    for entry in manifest["songs"]:
        arrangement = json.loads((directory / f"{entry['id']}.json").read_text(encoding="utf-8"))
        tracks = [_track(given, voices, catalog) for given in arrangement["tracks"]]
        song = Song.model_validate({**arrangement, "tracks": tracks})
        checked_song(song, catalog)
        examples.append(
            ExampleSong(
                id=entry["id"],
                title=entry["title"],
                description=entry["description"],
                use=entry["use"],
                cues=tuple(entry["cues"]),
                arrangement=arrangement,
                song=song,
            )
        )
    return examples


@lru_cache
def example_songs() -> dict[str, ExampleSong]:
    """The configured example songs by id, in order, read once per process."""
    songs = load_example_songs(get_settings().songs_dir, factory_voices(), get_catalog())
    return {s.id: s for s in songs}


def find_example(example_id: str) -> ExampleSong:
    """An example by id; ExampleNotFound otherwise."""
    try:
        return example_songs()[example_id]
    except KeyError:
        raise ExampleNotFound(example_id) from None
