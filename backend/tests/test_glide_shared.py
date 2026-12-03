"""The shared glide cases in contracts/glide, also run by Vitest on glide.ts."""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from app.patch.glide import glide_steps

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts" / "glide"
CASES = json.loads((CONTRACTS / "glide.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_glide_steps(case: dict[str, Any]) -> None:
    param = SimpleNamespace(**case["param"])
    steps = glide_steps(param, case["from"], case["to"], case["duration_s"])
    assert [{"t": t, "value": v} for t, v in steps] == case["expect"]
