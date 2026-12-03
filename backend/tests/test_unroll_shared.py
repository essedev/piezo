"""The shared unrolling cases in contracts/unroll, also run by Vitest on unroll.ts."""

import json
from pathlib import Path
from typing import Any

import pytest

from app.engine.catalog import Catalog
from app.patch.schema import Patch, patch_errors
from app.patch.unroll import unroll_patch, unrolled_params

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts" / "unroll"


def cases(name: str) -> list[Any]:
    data = json.loads((CONTRACTS / name).read_text())
    return [pytest.param(case, id=case["name"]) for case in data["cases"]]


@pytest.mark.parametrize("case", cases("unroll.json"))
def test_unroll_patch(case: dict[str, Any], catalog: Catalog) -> None:
    patch = Patch.model_validate(case["patch"])
    assert patch_errors(patch, catalog) == []
    unrolled = unroll_patch(patch, catalog)
    expect = case["expect"]
    assert unrolled.sound == {"modules": expect["modules"], "cables": expect["cables"]}
    assert unrolled.errors == expect["errors"]
    assert unrolled.cables_of == expect["cables_of"]


@pytest.mark.parametrize("case", cases("params.json"))
def test_unrolled_params(case: dict[str, Any], catalog: Catalog) -> None:
    change = case["change"]
    patch = Patch.model_validate(case["patch"])
    found = unrolled_params(patch, catalog, change["module"], change["param"], change["value"])
    assert found == case["expect"]
