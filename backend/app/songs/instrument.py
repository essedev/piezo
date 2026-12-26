"""An instrument: the smallest patch that plays a voice from a track's notes.

A keyboard, one instance of the voice, a speaker. It is what an arranger wants when they say "a
bass here", so a track can name a voice instead of carrying a patch wired by hand. The speaker
stays at half volume: six chord notes at full velocity must not clip a track before the song's
fader and master, which bring the level back.
"""

from collections import Counter
from collections.abc import Mapping
from typing import Any

from app.engine.catalog import Catalog
from app.library.factory import FactoryVoice
from app.library.given import given_patch
from app.patch.schema import INLET, OUTLET, SUB_PREFIX, Macro, Patch, PatchModule
from app.patch.voice import free_definition_id, voice_definition
from app.songs.schema import Song, Track

KEYS = "keys"
VOICE = "voice"
SPEAKER = "speaker"
SPEAKER_VOLUME = 0.5
# As many voices as a cable carries.
MAX_POLYPHONY = 8
# For a voice the user saved, which does not say: enough for a chord, a melody is none the worse.
OWN_VOICE_POLYPHONY = 4

# What the inlets of a user's own voice may be called, for each jack of the keyboard.
INLET_NAMES = {
    "pitch": {"pitch", "altezza", "nota", "note"},
    "gate": {"gate", "porta", "trigger"},
    "velocity": {"velocity", "forza", "vel"},
}


class NotAnInstrument(ValueError):
    """A voice a keyboard cannot play, or a knob it does not have; the message is in English,
    for an MCP client."""


def default_polyphony(factory: FactoryVoice | None) -> int:
    """How many notes an instrument plays at once when nobody says."""
    return OWN_VOICE_POLYPHONY if factory is None else factory.polyphony


def instrument_patch(
    voice: Patch,
    name: str,
    source_id: str,
    catalog: Catalog,
    polyphony: int = 1,
    knobs: Mapping[str, float] | None = None,
) -> Patch:
    """A patch that plays a voice from its keyboard, its knobs where asked or at their default."""
    jacks = _keyboard_jacks(voice)
    if not jacks:
        wanted = ", ".join(INLET_NAMES)
        raise NotAnInstrument(
            f'the voice "{name}" has no inlet called {wanted}: wire it in a patch of your own'
        )
    definition = voice_definition(voice, name, source_id)
    # Read by a person in the page: the definition is named after the voice, not "voice".
    definition_id = free_definition_id(voice, name)
    outlets = [m.id for m in voice.modules if m.type == OUTLET]
    sides = ["left", "right"] if len(outlets) > 1 else ["left"]
    if {"left", "right"} <= set(outlets):
        outlets = ["left", "right"]
    graph: dict[str, Any] = {
        "modules": [
            {"id": KEYS, "type": "keyboard", "params": {"voices": polyphony}},
            {
                "id": VOICE,
                "type": f"{SUB_PREFIX}{definition_id}",
                "params": checked_knobs(definition.patch.macros or [], knobs or {}, name),
                "label": definition.name,
            },
            {"id": SPEAKER, "type": "output", "params": {"volume": SPEAKER_VOLUME}},
        ],
        "cables": [
            *(_cable(KEYS, jack, VOICE, inlet) for jack, inlet in jacks.items()),
            *(
                _cable(VOICE, outlet, SPEAKER, side)
                for outlet, side in zip(outlets, sides, strict=False)
            ),
        ],
        "definitions": {
            definition_id: definition.model_dump(mode="json", by_alias=True, exclude_none=True)
        },
    }
    return given_patch(graph, catalog)


def voice_of(patch: Patch) -> tuple[PatchModule, list[Macro]] | None:
    """The voice an instrument plays and the knobs it has; None for any other patch."""
    module = next((m for m in patch.modules if m.id == VOICE), None)
    if module is None or not module.type.startswith(SUB_PREFIX):
        return None
    definition = (patch.definitions or {}).get(module.type.removeprefix(SUB_PREFIX))
    return None if definition is None else (module, definition.patch.macros or [])


def source_of(patch: Patch) -> str | None:
    """The id of the voice an instrument was made of."""
    found = voice_of(patch)
    if found is None:
        return None
    definition = (patch.definitions or {})[found[0].type.removeprefix(SUB_PREFIX)]
    return definition.source_patch_id


def set_instrument(
    patch: Patch, polyphony: int | None = None, knobs: Mapping[str, float] | None = None
) -> Patch:
    """An instrument with another polyphony or other knob values; what is left out stays."""
    found = voice_of(patch)
    if found is None:
        raise NotAnInstrument("the track does not play a voice: change its patch instead")
    voice, macros = found
    params: dict[str, dict[str, float]] = {}
    if knobs:
        params[VOICE] = checked_knobs(macros, knobs, voice.label or VOICE)
    if polyphony is not None:
        if all(m.id != KEYS for m in patch.modules):
            raise NotAnInstrument(f'the track has no keyboard called "{KEYS}"')
        params[KEYS] = {"voices": float(polyphony)}
    return patch.model_copy(
        update={
            "modules": [
                m.model_copy(update={"params": {**m.params, **params.get(m.id, {})}})
                for m in patch.modules
            ]
        }
    )


def checked_knobs(macros: list[Macro], knobs: Mapping[str, float], name: str) -> dict[str, float]:
    """The knob values, refused when the voice has no such knob or the value is out of range."""
    known = {m.id: m for m in macros}
    for knob, value in knobs.items():
        macro = known.get(knob)
        if macro is None:
            has = ", ".join(known) or "none"
            raise NotAnInstrument(f'"{name}" has no knob "{knob}"; its knobs are: {has}')
        if not macro.min <= value <= macro.max:
            raise NotAnInstrument(
                f'the knob "{knob}" goes from {macro.min:g} to {macro.max:g}, not {value:g}'
            )
    return dict(knobs)


def widest_chord(track: Track) -> int:
    """The most notes that start on the same beat."""
    starts = Counter(
        round(clip.start_beat + n.beat, 6) for clip in track.clips for n in clip.played()
    )
    return max(starts.values(), default=0)


def most_notes_at_once(track: Track) -> int:
    """The most notes a track ever holds together."""
    edges: list[tuple[float, int]] = []
    for clip in track.clips:
        for n in clip.played():
            start = clip.start_beat + n.beat
            # A note that ends where the next begins frees its voice first; the rounding keeps
            # two sums of the same beats equal.
            edges += [(round(start, 6), 1), (round(start + n.length_beats, 6), -1)]
    most = held = 0
    for _, step in sorted(edges):
        held += step
        most = max(most, held)
    return most


def polyphony_of(patch: Patch) -> int | None:
    """How many notes the patch plays at once: the voices of its largest keyboard."""
    voices = [int(m.params.get("voices", 1)) for m in patch.modules if m.type == "keyboard"]
    return max(voices) if voices else None


def arrangement_warnings(song: Song, ranges: Mapping[str, tuple[int, int]]) -> list[str]:
    """What an arrangement would lose without saying so: chords wider than their keyboard, notes
    outside what a voice is made for (`ranges`, by the id of the voice)."""
    warnings: list[str] = []
    for track in song.tracks:
        if not track.clips:
            continue
        plays = polyphony_of(track.patch)
        # One voice at a time is a choice: a bass whose notes overlap plays them tied.
        holds = widest_chord(track) if plays == 1 else most_notes_at_once(track)
        if plays is not None and holds > plays:
            warnings.append(
                f'Track "{track.id}" holds up to {holds} notes but plays {plays} at once: the '
                "rest are cut. Raise its polyphony or thin the chords."
            )
        made_for = ranges.get(source_of(track.patch) or "")
        if made_for is not None:
            low, high = made_for
            pitches = {n.note for clip in track.clips for n in clip.notes}
            outside = sorted(p for p in pitches if not low <= p <= high)
            if outside:
                warnings.append(
                    f'Track "{track.id}" plays {", ".join(map(str, outside[:6]))}, outside the '
                    f"{low} to {high} its voice is made for."
                )
    return warnings


def _keyboard_jacks(voice: Patch) -> dict[str, str]:
    """The inlet each jack of the keyboard feeds, found by its id or its label."""
    jacks: dict[str, str] = {}
    for m in voice.modules:
        if m.type != INLET:
            continue
        names = {m.id.lower(), (m.label or "").lower()}
        for jack, known in INLET_NAMES.items():
            if jack not in jacks and names & known:
                jacks[jack] = m.id
                break
    return jacks


def _cable(module: str, port: str, to_module: str, to_port: str) -> dict[str, Any]:
    return {
        "from": {"module": module, "port": port},
        "to": {"module": to_module, "port": to_port},
    }
