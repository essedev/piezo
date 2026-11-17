"""The engine.wasm the browser runs, hosted in this process through the Python binding.

The catalog reads the module types from it and the renders play moments on it
(app/render/engine.py): one binary, so the backend hears what the page plays.
"""

import hashlib
import sys
from pathlib import Path
from typing import TYPE_CHECKING

from app.core.config import get_settings

if TYPE_CHECKING:
    from piezo_engine import PiezoEngine


def new_engine(wasm: Path, bindings: Path, sample_rate: float) -> PiezoEngine:
    """A fresh engine instance of an engine.wasm, through the binding in engine/bindings."""
    if not wasm.is_file():
        raise FileNotFoundError(f"{wasm} is missing: build it with `make engine`")
    # The binding is a single module next to the engine, not a package: it ships with the wasm.
    if str(bindings) not in sys.path:
        sys.path.insert(0, str(bindings))
    from piezo_engine import PiezoEngine

    return PiezoEngine(wasm, sample_rate)


def configured_engine(sample_rate: float) -> PiezoEngine:
    """A fresh engine instance of the configured engine.wasm."""
    settings = get_settings()
    return new_engine(settings.engine_wasm, settings.engine_bindings, sample_rate)


def engine_version() -> str:
    """The SHA-256 of the configured engine.wasm: a render is valid for this binary only.

    Read at every render, not cached: `make engine` replaces the file under a running backend.
    """
    return hashlib.sha256(get_settings().engine_wasm.read_bytes()).hexdigest()
