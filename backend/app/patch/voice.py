"""Voices (docs/features/subpatch.md #Voice library (S5)): saved patches with the face of a
sub-patch, copied into a patch as a definition that keeps the link to where it came from.

The Python twin of frontend/src/features/subpatch/lib/voice.ts; contracts/voices keeps the two
aligned. The MCP tools and the voices API use it; the page does the same in TypeScript.
"""

import re
import unicodedata

from app.core.locale import say
from app.engine.catalog import Catalog
from app.patch.operation_models import AddModule, Operation, SetDefinition
from app.patch.operations import free_module_id
from app.patch.schema import OUTLET, SUB_PREFIX, Definition, InnerPatch, Patch, Position

# A definition's name, as the page cuts it.
MAX_DEFINITION_NAME = 60


class NotAVoice(ValueError):
    """A saved patch that cannot become a sub-patch; the message is for the user."""


def is_voice(patch: Patch) -> bool:
    """Whether a patch can enter another as a sub-patch: an Outlet to be heard through, and no
    sub-patches of its own (they do not nest)."""
    return not patch.definitions and any(m.type == OUTLET for m in patch.modules)


def voice_definition(patch: Patch, name: str, source_patch_id: str) -> Definition:
    """A saved patch as a definition: its modules, cables, layout and exposed knobs, its name,
    and the link to it. Scenes and tempo stay behind: they belong to a patch that plays."""
    if patch.definitions:
        raise NotAVoice(
            say(
                "holds sub-patches, and sub-patches do not nest",
                "contiene sub-patch, e le sub-patch non si annidano",
            )
        )
    if not any(m.type == OUTLET for m in patch.modules):
        raise NotAVoice(
            say(
                "has no Outlets: inside another patch it would not be heard",
                "non ha Uscite: dentro un'altra patch non si sentirebbe",
            )
        )
    inside = InnerPatch(
        modules=patch.modules, cables=patch.cables, layout=patch.layout, macros=patch.macros
    )
    return Definition(
        name=name.strip()[:MAX_DEFINITION_NAME] or "Voce",
        source_patch_id=source_patch_id,
        patch=inside,
    )


def free_definition_id(patch: Patch, name: str) -> str:
    """A definition id from a name, free in the patch: "cassa", "cassa-2"... As
    freeDefinitionId in TypeScript."""
    plain = "".join(c for c in unicodedata.normalize("NFD", name) if not "̀" <= c <= "ͯ").lower()
    base = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")
    base = re.sub(r"^[^a-z]+", "", base) or "sub-patch"
    taken = patch.definitions or {}
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"


def insert_voice_ops(
    patch: Patch,
    catalog: Catalog,
    voice: Patch,
    name: str,
    source_patch_id: str,
    position: Position,
) -> list[Operation]:
    """The operations that put a voice in a patch as an instance at `position`: its definition
    first, unless the patch already holds a copy of the same saved patch, which the new
    instance shares (a newer version comes in only with refresh_voice_ops)."""
    definitions = patch.definitions or {}
    held = next(
        (key for key, d in definitions.items() if d.source_patch_id == source_patch_id), None
    )
    ops: list[Operation] = []
    if held is None:
        definition = voice_definition(voice, name, source_patch_id)
        held = free_definition_id(patch, definition.name)
        ops.append(SetDefinition(id=held, definition=definition))
        patch = patch.model_copy(update={"definitions": {**definitions, held: definition}})
    module_type = f"{SUB_PREFIX}{held}"
    module_id = free_module_id(patch, catalog, module_type)
    ops.append(AddModule(id=module_id, type=module_type, position=position))
    return ops


def refresh_voice_ops(patch: Patch, definition_id: str, voice: Patch) -> list[Operation]:
    """The operation that brings a definition up to the saved patch it came from, read again:
    its name stays the one the patch gave it."""
    definition = (patch.definitions or {}).get(definition_id)
    if definition is None or definition.source_patch_id is None:
        raise NotAVoice(
            say(
                "the sub-patch does not come from the library",
                "la sub-patch non viene dalla libreria",
            )
        )
    fresh = voice_definition(voice, definition.name, definition.source_patch_id)
    return [SetDefinition(id=definition_id, definition=fresh)]
