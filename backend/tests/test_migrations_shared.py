"""The shared migration cases in contracts/migrations, also run by Vitest on migratePatch."""

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from app.patch.schema import Patch, migrate_patch

CASES = json.loads(
    (Path(__file__).resolve().parents[2] / "contracts" / "migrations" / "patch.json").read_text()
)["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_migrate_patch(case: dict[str, Any]) -> None:
    data = copy.deepcopy(case["input"])
    assert migrate_patch(data) == case["expect"]
    # The input is plain data the caller may still hold: never changed in place.
    assert data == case["input"]


def test_a_v1_patch_validates_as_the_migrated_v2_patch() -> None:
    first = CASES[0]
    assert Patch.model_validate(first["input"]).to_json() == first["expect"]
