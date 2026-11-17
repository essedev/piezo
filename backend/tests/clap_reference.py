"""The probes of CLAP's fidelity check: signals and descriptions whose torch embeddings sit in
tests/data/clap_reference.json, written by scripts/export_clap.py --reference.

The export compares the ONNX pipeline with torch on them before installing the files, and
test_clap.py compares the installed model with the stored embeddings, without torch.
"""

from pathlib import Path

import numpy as np
from numpy.typing import NDArray

REFERENCE = Path(__file__).resolve().parent / "data" / "clap_reference.json"
SAMPLE_RATE = 48000
# Cosine between the backend's embedding and torch's, measured at 1 - 1e-7 on arm64 and amd64.
MIN_COSINE = 1 - 1e-5
PROBE_TEXTS = [
    "white noise",
    "a pure clean sine tone",
    "a dark warm pad that slowly opens up, with two detuned oscillators beating gently",
    "fast acid bassline",
]


def _seconds(duration: float) -> NDArray[np.float64]:
    return np.arange(round(duration * SAMPLE_RATE)) / SAMPLE_RATE


def probe_signals() -> dict[str, NDArray[np.float32]]:
    """Mono 48 kHz signals: shorter than a window, and long enough for three windows."""
    sine = 0.3 * np.sin(2 * np.pi * 440.0 * _seconds(3.0))
    noise = 0.2 * np.random.default_rng(7).standard_normal(len(_seconds(3.0)))
    t = _seconds(25.0)
    # A slow upward sweep over a fifth-apart drone: each window hears something else.
    sweep = 0.2 * np.sin(2 * np.pi * (110.0 * t + 8.0 * t**2)) + 0.1 * np.sin(2 * np.pi * 165 * t)
    pluck = np.zeros(len(_seconds(4.0)))
    for i in range(16):
        start = i * SAMPLE_RATE // 4
        tail = _seconds(0.25)
        pluck[start : start + len(tail)] += np.sin(2 * np.pi * 330.0 * tail) * np.exp(-tail * 20)
    signals = {"sine": sine, "noise": noise, "sweep": sweep, "pluck": 0.5 * pluck}
    return {name: s.astype(np.float32) for name, s in signals.items()}
