"""The voice tools of the MCP server (docs/features/subpatch.md #Voice library (S5)): the voices
of the factory and the saved patches that enter another as sub-patches, what the user thought of
the music they played in, and the writes that put one in the live patch, bring it up to date or
save one.
"""

from typing import Annotated, Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

from app.engine.catalog import Catalog, get_catalog
from app.library.names import InvalidName, checked_name
from app.library.service import (
    MAX_PATCHES_PER_USER,
    InvalidPatch,
    LibraryFull,
    create_patch,
)
from app.library.voices import Taste, Voice, VoiceNotFound, face, find_voice, list_voices
from app.mcp.context import McpCall, current_call
from app.mcp.describe import free_position
from app.mcp.library_tools import tell_pages
from app.mcp.live import earlier_change
from app.mcp.read_tools import as_text
from app.mcp.write_tools import ExpectedVersion, IdempotencyKey, Note, already, result, write
from app.oauth import scopes
from app.patch.operation_models import AddModule, SetDefinition
from app.patch.schema import OUTLET, Patch, Position, empty_patch
from app.patch.service import AlreadyApplied, find_live_patch
from app.patch.voice import NotAVoice, insert_voice_ops, refresh_voice_ops

VoiceId = Annotated[
    str,
    Field(max_length=80, description='The id of a voice, from list_voices ("factory:bass-acid").'),
]
# What every voice of the factory shares, said once instead of thirty times.
FACTORY_FACE = (
    "Every factory voice has the inlets pitch, gate and velocity, the outlets left and right and "
    "knobs from 0 to 1 (`knobs` gives each one's default); all are leveled to sit together at "
    "gain 0. `notes` is the range it is made for, null when the pitch does not matter."
)


def _taste(taste: Taste) -> dict[str, Any]:
    return {
        "judged": taste.judged,
        "liked": taste.liked,
        "valence": None if taste.valence is None else round(taste.valence, 2),
        "arousal": None if taste.arousal is None else round(taste.arousal, 2),
        "words": taste.words,
    }


def _face(patch: Patch) -> dict[str, Any]:
    labels = {m.id: m.label or m.id for m in patch.modules}
    jacks = face(patch)
    return {
        "inputs": [{"id": i, "label": labels[i]} for i in jacks["inputs"]],
        "outputs": [{"id": o, "label": labels[o]} for o in jacks["outputs"]],
        "knobs": [
            {"id": m.id, "label": m.label, "min": m.min, "max": m.max, "default": m.default}
            for m in patch.macros or []
        ],
    }


def _voice(voice: Voice, held: dict[str, str]) -> dict[str, Any]:
    data: dict[str, Any] = {"id": voice.id, "name": voice.name}
    if voice.factory is None:
        data |= {**_face(voice.patch), "taste": _taste(voice.taste)}
    else:
        made = voice.factory
        data |= {
            "role": made.role,
            "description": made.description["en"],
            "notes": None if made.low is None else [made.low, made.high],
            "polyphony": made.polyphony,
            "knobs": {m.id: m.default for m in voice.patch.macros or []},
            "tags": list(made.tags),
        }
        if voice.taste.judged:
            data["taste"] = _taste(voice.taste)
    if voice.id in held:
        data["in_live_patch"] = held[voice.id]
    return data


async def _live(call: McpCall) -> Patch:
    async with call.sessions() as session:
        live = await find_live_patch(session, call.access.user_id)
    return Patch.model_validate(live.patch) if live else empty_patch()


def _held(patch: Patch) -> dict[str, str]:
    """The live patch's definitions copied from a voice, by the voice's id."""
    return {
        d.source_patch_id: key
        for key, d in (patch.definitions or {}).items()
        if d.source_patch_id is not None
    }


async def list_voices_tool(
    role: Annotated[
        str | None,
        Field(
            description="Only the factory voices of this role: kick, snare, clap, hat, perc, "
            "kit, bass, lead, pluck, bell, keys, chord, pad, fx. The user's own always come."
        ),
    ] = None,
) -> str:
    """The voices to compose with, instead of wiring oscillators from scratch: the factory's,
    ready to play for every role, and the user's own (saved patches with an outlet and no
    sub-patches inside). A song's track takes one by its id (`voice` in create_song and
    set_tracks); add_voice puts one in the live patch. Each has its knobs and its taste, the
    user's judgments of the moments and song renders that used it (`liked` counts those with a
    positive valence). The most liked come first; `in_live_patch` names the definition when the
    live patch already holds a copy."""
    call = current_call(scopes.READ)
    catalog = get_catalog()
    async with call.sessions() as session:
        voices = await list_voices(session, call.access.user_id, catalog)
    if role is not None:
        roles = {v.factory.role for v in voices if v.factory}
        if role not in roles:
            raise ToolError(f'No role "{role}": the roles are {", ".join(sorted(roles))}.')
        voices = [v for v in voices if v.factory is None or v.factory.role == role]
    held = _held(await _live(call))
    return as_text({"voices": [_voice(v, held) for v in voices], "factory": FACTORY_FACE})


async def saved_voice(call: McpCall, voice_id: str, catalog: Catalog) -> Voice:
    """The voice with this id, or the reason a client can act on."""
    async with call.sessions() as session:
        try:
            return await find_voice(session, call.access.user_id, voice_id, catalog)
        except VoiceNotFound:
            raise ToolError(f'No voice "{voice_id}": see list_voices.') from None
        except InvalidPatch as error:
            raise ToolError(f"The saved patch no longer plays: {error}.") from None
        except NotAVoice:
            raise ToolError(
                "This saved patch is not a voice: it needs at least one outlet and no sub-patches."
            ) from None


async def get_voice_tool(voice_id: VoiceId) -> str:
    """One voice whole, with `definition`: the JSON to put under a patch's `definitions` (its
    id is yours to choose, lowercase ASCII) and to instance as a module of type
    sub:<definition id>. For a track that just plays the voice you do not need it: pass its id
    as `voice` in create_song. Read it to see how the voice is made, or to put several voices in
    one patch. It keeps the link to the voice (`source_patch_id`)."""
    call = current_call(scopes.READ)
    catalog = get_catalog()
    voice = await saved_voice(call, voice_id, catalog)
    definition = insert_voice_ops(
        empty_patch(), catalog, voice.patch, voice.name, voice.id, Position(x=0, y=0)
    )[0]
    assert isinstance(definition, SetDefinition)
    return as_text(
        {
            "id": voice.id,
            "name": voice.name,
            **_face(voice.patch),
            "definition_id": definition.id,
            "definition": definition.definition.model_dump(
                mode="json", by_alias=True, exclude_none=True
            ),
        }
    )


async def add_voice_tool(
    voice_id: VoiceId,
    near: Annotated[
        str | None,
        Field(description="The id of a module to place it beside, usually the one it connects to."),
    ] = None,
    idempotency_key: IdempotencyKey = None,
    expected_version: ExpectedVersion = None,
    note: Note = None,
) -> str:
    """Puts a voice in the live patch as a sub-patch instance: its definition, copied from the
    library with the link to it, and an instance beside `near` or right of the patch, as one
    undo step. If the live patch already holds a copy of this voice, the new instance shares it
    (refresh_voice brings a copy up to date). Returns the instance's id, to connect its jacks."""
    call = current_call(scopes.WRITE)
    if idempotency_key is not None and (earlier := await earlier_change(call, idempotency_key)):
        return already(earlier)
    catalog = get_catalog()
    voice = await saved_voice(call, voice_id, catalog)
    patch = await _live(call)
    if near is not None and all(m.id != near for m in patch.modules):
        raise ToolError(f'There is no module "{near}" to place it near: see get_patch.')
    ops = insert_voice_ops(patch, catalog, voice.patch, voice.name, voice.id, Position(x=0, y=0))
    added = ops[-1]
    assert isinstance(added, AddModule)
    scope = patch
    if isinstance(ops[0], SetDefinition):
        definitions = {**(patch.definitions or {}), ops[0].id: ops[0].definition}
        scope = patch.model_copy(update={"definitions": definitions})
    added = added.model_copy(update={"position": free_position(scope, catalog, added.type, near)})
    try:
        outcome = await write(call, [*ops[:-1], added], idempotency_key, expected_version, note)
    except AlreadyApplied:
        earlier = await earlier_change(call, idempotency_key or "")
        assert earlier is not None
        return already(earlier)
    return result(outcome, module_id=added.id, definition=added.type.removeprefix("sub:"))


async def refresh_voice_tool(
    definition: Annotated[
        str, Field(description="The id of a definition of the live patch copied from a voice.")
    ],
    idempotency_key: IdempotencyKey = None,
    expected_version: ExpectedVersion = None,
    note: Note = None,
) -> str:
    """Brings a sub-patch of the live patch up to the voice it was copied from, read again from
    the library ("update from the library"): every instance changes, knobs and jacks that are
    gone are let go, as one undo step. The definition keeps its name."""
    call = current_call(scopes.WRITE)
    if idempotency_key is not None and (earlier := await earlier_change(call, idempotency_key)):
        return already(earlier)
    catalog = get_catalog()
    patch = await _live(call)
    found = (patch.definitions or {}).get(definition)
    if found is None:
        raise ToolError(f'There is no definition "{definition}": see get_patch.')
    if found.source_patch_id is None:
        raise ToolError(f'The definition "{definition}" was made in this patch, not copied.')
    voice = await saved_voice(call, found.source_patch_id, catalog)
    try:
        ops = refresh_voice_ops(patch, definition, voice.patch)
    except NotAVoice as error:
        raise ToolError(f"Cannot refresh: {error}.") from None
    try:
        outcome = await write(call, list(ops), idempotency_key, expected_version, note)
    except AlreadyApplied:
        earlier = await earlier_change(call, idempotency_key or "")
        assert earlier is not None
        return already(earlier)
    return result(outcome)


async def save_voice_tool(
    definition: Annotated[
        str, Field(description="The id of a definition of the live patch to save as a voice.")
    ],
    name: Annotated[
        str | None,
        Field(max_length=480, description="The voice's name; the definition's name if absent."),
    ] = None,
    note: Note = None,
) -> str:
    """Saves a sub-patch of the live patch in the library as a voice, a saved patch of its own,
    and links the definition to it, so refresh_voice can bring it up to date later. Save only
    when the user asks, or agrees: the library is theirs."""
    call = current_call(scopes.WRITE)
    catalog = get_catalog()
    user_id = call.access.user_id
    patch = await _live(call)
    found = (patch.definitions or {}).get(definition)
    if found is None:
        raise ToolError(f'There is no definition "{definition}": see get_patch.')
    inside = found.patch
    if not any(m.type == OUTLET for m in inside.modules):
        raise ToolError("A voice needs at least one outlet, to be heard where it goes.")
    graph = {
        "schema_version": patch.schema_version,
        **inside.model_dump(mode="json", by_alias=True, exclude_none=True),
    }
    try:
        cleaned = checked_name(name if name is not None else found.name)
    except InvalidName as error:
        raise ToolError(f"Invalid name: {error}.") from None
    async with call.sessions() as session, session.begin():
        try:
            row = await create_patch(
                session, user_id, name=cleaned, graph=graph, catalog=catalog, origin="llm"
            )
        except LibraryFull:
            raise ToolError(
                f"The library is full ({MAX_PATCHES_PER_USER} patches): ask the user to "
                "delete some."
            ) from None
        voice_id = row.id
    linked = found.model_copy(update={"source_patch_id": str(voice_id)})
    outcome = await write(call, [SetDefinition(id=definition, definition=linked)], None, None, note)
    await tell_pages(call, user_id)
    return result(outcome, voice_id=str(voice_id), name=cleaned)
