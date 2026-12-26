"""The English names of the modules (app/engine/labels.py) against the engine's catalog."""

import re

import pytest

from app.engine.catalog import ModuleSpec, get_catalog
from app.engine.labels import english_names, in_english
from app.mcp.describe import catalog_entry
from app.mcp.instructions import INSTRUCTIONS
from app.patch.check import check_patch
from app.patch.schema import Patch, inner_catalog

SPECS = get_catalog().modules


def test_the_table_covers_the_catalog_exactly() -> None:
    names = english_names()
    assert set(names) == {spec.type for spec in SPECS}
    for spec in SPECS:
        named = names[spec.type]
        assert set(named.inputs) == {p.id for p in spec.inputs}, spec.type
        assert set(named.outputs) == {p.id for p in spec.outputs}, spec.type
        assert set(named.params) == {p.id for p in spec.params}, spec.type
        for param in spec.params:
            options = named.params[param.id].options
            assert len(options) == len(param.options), f"{spec.type}.{param.id}"


def test_labels_are_unique_and_never_empty() -> None:
    labels = [in_english(spec).label for spec in SPECS]
    assert len(set(labels)) == len(labels)
    for spec in SPECS:
        english = in_english(spec)
        jacks = [port.label for port in english.inputs + english.outputs]
        shown = [english.label, english.kind, *jacks, *(p.label for p in english.params)]
        assert all(text.strip() for text in shown), spec.type


def test_only_the_names_change() -> None:
    def nameless(spec: ModuleSpec) -> dict[str, object]:
        data = spec.model_dump(exclude={"label", "kind"})
        for item in (*data["inputs"], *data["outputs"], *data["params"]):
            for key in ("label", "unit", "options"):
                item.pop(key, None)
        return data

    for spec in SPECS:
        assert nameless(in_english(spec)) == nameless(spec)


@pytest.mark.parametrize("module_type", ["inlet", "outlet"])
def test_the_jacks_of_a_sub_patch_have_english_names(module_type: str) -> None:
    spec = inner_catalog(get_catalog()).module(module_type)
    assert spec is not None
    english = in_english(spec)
    assert (english.label, english.kind) == (
        module_type.capitalize(),
        f"sub-patch {module_type}",
    )
    assert [p.label for p in (*english.inputs, *english.outputs)] == ["Signal"]


def test_a_type_of_the_users_keeps_its_names() -> None:
    mine = SPECS[0].model_copy(update={"type": "sub:voce", "label": "Voce", "kind": "sub-patch"})
    assert in_english(mine) == mine


def test_what_a_model_reads_names_modules_in_english() -> None:
    """Every Italian name that differs from the English one is only ever a label_it."""
    italian = {s.label for s in SPECS} - {in_english(s).label for s in SPECS}
    named = re.compile(rf"\b({'|'.join(sorted(italian))})\b")
    # The instructions quote one, to say what label_it is.
    assert set(named.findall(INSTRUCTIONS)) == {"Cristallo"}
    for spec in SPECS:
        entry = catalog_entry(spec)
        assert entry.pop("label_it") == spec.label
        assert not named.search(str(entry)), spec.type
    lonely = {
        "schema_version": 4,
        "modules": [{"id": "valvola-1", "type": "vca", "params": {}}],
        "cables": [],
        "layout": {"modules": {}},
    }
    patches = [lonely, {**lonely, "modules": []}]
    for data in patches:
        for finding in check_patch(Patch.model_validate(data), get_catalog(), pages_open=1):
            assert not named.search(finding.message + finding.fix), finding.code
