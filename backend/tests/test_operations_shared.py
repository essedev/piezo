"""The shared operation cases in contracts/operations, also run by Vitest on operations.ts."""

import json
from pathlib import Path
from typing import Any

import pytest

from app.core.locale import Locale, speaking
from app.engine.catalog import Catalog
from app.patch.operation_models import OPERATIONS, operations_json
from app.patch.operations import OperationError, apply_operations, free_module_id
from app.patch.schema import Patch, patch_errors

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"


def load(path: Path) -> Any:
    return json.loads(path.read_text())


ENGLISH: dict[str, str] = load(CONTRACTS / "messages" / "operations.json")["english"]


def patch_data(ref: str | dict[str, Any]) -> dict[str, Any]:
    """A case's patch: the name of a file in contracts/patches, or the patch itself."""
    if isinstance(ref, str):
        data: dict[str, Any] = load(CONTRACTS / "patches" / f"{ref}.json")
        return data
    return ref


def cases(subject: str) -> list[Any]:
    found = []
    for path in sorted((CONTRACTS / "operations").glob("*.json")):
        data = load(path)
        if data["subject"] == subject:
            found += [
                pytest.param(case, id=f"{path.stem}: {case['name']}") for case in data["cases"]
            ]
    return found


@pytest.mark.parametrize("path", sorted((CONTRACTS / "patches").glob("*.json")), ids=str)
def test_fixture_patches_are_valid(path: Path, catalog: Catalog) -> None:
    assert patch_errors(Patch.model_validate(load(path)), catalog) == []


@pytest.mark.parametrize("case", cases("apply_operations"))
def test_apply_operations(case: dict[str, Any], catalog: Catalog) -> None:
    start = Patch.model_validate(patch_data(case["patch"]))
    ops = OPERATIONS.validate_python(case["ops"])
    expect = case["expect"]
    if "error" in expect:
        # The cases hold the Italian message; its English one is in messages/operations.json.
        messages: dict[Locale, str] = {"it": expect["error"], "en": ENGLISH[expect["error"]]}
        for locale, message in messages.items():
            with speaking(locale), pytest.raises(OperationError) as error:
                apply_operations(start, ops, catalog)
            assert str(error.value) == message
        return
    applied = apply_operations(start, ops, catalog)
    assert applied.patch.to_json() == expect["patch"]
    assert operations_json(applied.inverse) == expect["inverse"]
    # The inverse restores the starting patch exactly, list order included.
    assert (
        apply_operations(applied.patch, applied.inverse, catalog).patch.to_json() == start.to_json()
    )


@pytest.mark.parametrize("case", cases("free_module_id"))
def test_free_module_id(case: dict[str, Any], catalog: Catalog) -> None:
    patch = Patch.model_validate(patch_data(case["patch"]))
    assert free_module_id(patch, catalog, case["type"]) == case["expect"]["id"]


def test_every_english_message_belongs_to_a_case() -> None:
    expected = {case.values[0]["expect"].get("error") for case in cases("apply_operations")}
    assert set(ENGLISH) == expected - {None}


def test_every_operation_is_covered() -> None:
    covered = {op["op"] for case in cases("apply_operations") for op in case.values[0]["ops"]}
    assert covered == {
        "add_module",
        "remove_module",
        "move_module",
        "connect",
        "disconnect",
        "set_amount",
        "set_param",
        "set_frame",
        "remove_frame",
        "set_label",
        "set_macro",
        "remove_macro",
        "set_definition",
        "remove_definition",
        "set_scene",
        "remove_scene",
        "recall_scene",
        "set_tempo",
        "replace_patch",
    }
