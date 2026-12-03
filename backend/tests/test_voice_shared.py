"""The shared voice cases in contracts/voices, also run by Vitest on voice.ts."""

import json
from pathlib import Path
from typing import Any

import pytest

from app.engine.catalog import get_catalog
from app.patch.operation_models import Operation
from app.patch.operations import apply_operations
from app.patch.schema import Patch, Position
from app.patch.voice import NotAVoice, insert_voice_ops, refresh_voice_ops

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts" / "voices"
CASES = json.loads((CONTRACTS / "voices.json").read_text())["cases"]


def run(case: dict[str, Any]) -> list[Operation]:
    patch = Patch.model_validate(case["patch"])
    if case["kind"] == "insert":
        voice = case["voice"]
        return insert_voice_ops(
            patch,
            get_catalog(),
            Patch.model_validate(voice["patch"]),
            voice["name"],
            voice["id"],
            Position.model_validate(case["position"]),
        )
    return refresh_voice_ops(patch, case["definition"], Patch.model_validate(case["voice"]))


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_voices(case: dict[str, Any]) -> None:
    if case.get("error"):
        with pytest.raises(NotAVoice):
            run(case)
        return
    made = run(case)
    ops = [op.model_dump(mode="json", by_alias=True, exclude_none=True) for op in made]
    assert ops == case["expect"]
    # The patch takes them: the voice plays as a sub-patch.
    apply_operations(Patch.model_validate(case["patch"]), made, get_catalog())
