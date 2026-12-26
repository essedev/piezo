"""An instrument: the smallest patch that plays a voice from a track's notes.

A keyboard, one instance of the voice, a speaker, and a room beside them when asked. It is what
an arranger wants when they say "a bass here", so a track can name a voice instead of carrying a
patch wired by hand. The speaker stays at half volume: six chord notes at full velocity must not
clip a track before the song's fader and master, which bring the level back.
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
# The room around a voice: a send that sums its notes, a low cut that keeps the bass out, the
# reverb and its return, whose master is how much of it is heard (0 to 1). The voice itself goes
# straight to the speaker, untouched.
SPACE = "space"
SPACE_PARAM = "master"
SPACE_MODULES: tuple[dict[str, Any], ...] = (
    {"id": "send", "type": "mixer", "params": {"level1": 1.0, "level2": 1.0}},
    {"id": "low-cut", "type": "svf", "params": {"cutoff": 180.0, "resonance": 0.0}},
    {"id": "room", "type": "reverb", "params": {"decay": 1.4, "size": 1.0, "damp": 0.45, "mix": 1}},
    {
        "id": SPACE,
        "type": "mixer",
        "params": {"level1": 1.0, "level2": 1.0, "pan1": -1.0, "pan2": 1.0},
    },
)
SPACE_CABLES = (
    ("send", "left", "low-cut", "in"),
    ("low-cut", "highpass", "room", "in"),
    ("room", "left", SPACE, "in1"),
    ("room", "right", SPACE, "in2"),
    (SPACE, "left", SPEAKER, "left"),
    (SPACE, "right", SPEAKER, "right"),
)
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
    space: float | None = None,
) -> Patch:
    """A patch that plays a voice from its keyboard, its knobs where asked or at their default,
    with a room around it when `space` says how much."""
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
    made = given_patch(graph, catalog)
    return made if space is None else with_space(made, space, catalog)


def with_space(patch: Patch, amount: float, catalog: Catalog) -> Patch:
    """An instrument with this much room around its voice: the room is built the first time, also
    with none of it to hear yet (a curve may open it), then only its return moves."""
    modules = {m.id for m in patch.modules}
    if SPACE in modules:
        return _with_params(patch, {SPACE: {SPACE_PARAM: amount}})
    outlets = [c.from_.port for c in patch.cables if c.from_.module == VOICE]
    if not outlets or SPEAKER not in modules or modules & {m["id"] for m in SPACE_MODULES}:
        raise NotAnInstrument("the track is a patch of its own: add a reverb to it instead")
    graph = patch.to_json()
    # The layout is computed again with the new modules in it.
    graph.pop("layout", None)
    graph["modules"] += [
        {**m, "params": {**m["params"], SPACE_PARAM: amount}} if m["id"] == SPACE else m
        for m in SPACE_MODULES
    ]
    sends = zip(dict.fromkeys(outlets), ("in1", "in2"), strict=False)
    graph["cables"] += [_cable(VOICE, outlet, "send", channel) for outlet, channel in sends]
    graph["cables"] += [_cable(*ends) for ends in SPACE_CABLES]
    fed = {c.to.port for c in patch.cables if c.to.module == SPEAKER}
    if "right" not in fed:
        # The speaker sends its left inlet to both sides only while the right one is free: the
        # room takes it, so a voice with one outlet needs its own cable there.
        graph["cables"] += [
            _cable(c.from_.module, c.from_.port, SPEAKER, "right")
            for c in patch.cables
            if c.to.module == SPEAKER and c.to.port == "left"
        ]
    return given_patch(graph, catalog)


def _with_params(patch: Patch, params: Mapping[str, Mapping[str, float]]) -> Patch:
    return patch.model_copy(
        update={
            "modules": [
                m.model_copy(update={"params": {**m.params, **params.get(m.id, {})}})
                for m in patch.modules
            ]
        }
    )


def space_of(patch: Patch) -> float:
    """How much room an instrument has around its voice."""
    room = next((m for m in patch.modules if m.id == SPACE), None)
    return 0.0 if room is None else room.params.get(SPACE_PARAM, 0.0)


def own_modules(patch: Patch) -> list[str]:
    """The modules of an instrument that somebody added or that are missing from the plain one:
    with any, the track is more than its voice."""
    room = {m["id"] for m in SPACE_MODULES}
    return [m.id for m in patch.modules if m.id not in {KEYS, VOICE, SPEAKER, *room}]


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
    patch: Patch,
    catalog: Catalog,
    polyphony: int | None = None,
    knobs: Mapping[str, float] | None = None,
    space: float | None = None,
) -> Patch:
    """An instrument with another polyphony, other knob values or another room; what is left out
    stays."""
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
    changed = _with_params(patch, params)
    return changed if space is None else with_space(changed, space, catalog)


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
