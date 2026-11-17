"""CLAP in the backend: the installed export against the torch embeddings stored by
scripts/export_clap.py, the windowing of long audio, and texts that describe a sound landing
closer to it than texts that do not. Real model, from `make clap`."""

import json

import numpy as np
import pytest

from app.clap import DIMENSIONS, EMBEDDING_MODEL, mel
from app.clap.runtime import get_clap
from tests.clap_reference import MIN_COSINE, PROBE_TEXTS, REFERENCE, probe_signals


def test_the_export_matches_torch() -> None:
    stored = json.loads(REFERENCE.read_text())
    assert stored["model"] == EMBEDDING_MODEL
    clap = get_clap()
    for name, signal in probe_signals().items():
        vector = clap.embed_audio(signal, mel.SAMPLE_RATE)
        assert vector.shape == (DIMENSIONS,) and vector.dtype == np.float32
        assert np.linalg.norm(vector) == pytest.approx(1.0, abs=1e-5)
        assert float(vector @ stored["embeddings"][f"audio:{name}"]) >= MIN_COSINE, name
    texts = clap.embed_texts(PROBE_TEXTS)
    assert texts.shape == (len(PROBE_TEXTS), DIMENSIONS)
    assert np.linalg.norm(texts, axis=1) == pytest.approx(np.ones(len(PROBE_TEXTS)), abs=1e-5)
    for text, vector in zip(PROBE_TEXTS, texts, strict=True):
        assert float(vector @ stored["embeddings"][f"text:{text}"]) >= MIN_COSINE, text
    # Alone or padded in a batch, a description has the same embedding.
    alone = clap.embed_texts([PROBE_TEXTS[2]])[0]
    assert float(alone @ texts[2]) >= MIN_COSINE


def test_long_audio_is_cut_into_full_windows() -> None:
    assert mel.window_starts(3 * mel.SAMPLE_RATE) == [0]
    assert mel.window_starts(mel.WINDOW_SAMPLES) == [0]
    starts = mel.window_starts(25 * mel.SAMPLE_RATE)
    assert starts == [0, 7 * mel.SAMPLE_RATE + mel.SAMPLE_RATE // 2, 15 * mel.SAMPLE_RATE]
    assert mel.features(np.zeros(60 * mel.SAMPLE_RATE)).shape == (6, 1, mel.FRAMES, mel.N_MELS)
    # A short sound is repeated whole to fill the window, the rest is silence.
    short = np.arange(1, 4 * mel.SAMPLE_RATE + 1, dtype=np.float64)
    padded = mel.repeat_pad(short)
    assert np.array_equal(padded[: 8 * mel.SAMPLE_RATE], np.tile(short, 2))
    assert not padded[8 * mel.SAMPLE_RATE :].any()


def test_a_fitting_description_is_closer_than_one_that_does_not_fit() -> None:
    clap = get_clap()
    t = np.arange(3 * mel.SAMPLE_RATE) / mel.SAMPLE_RATE
    noise = clap.embed_audio(0.2 * np.random.default_rng(3).standard_normal(len(t)), 48000)
    sine = clap.embed_audio(0.3 * np.sin(2 * np.pi * 440.0 * t), 48000)
    white, clean = clap.embed_texts(["white noise", "a pure clean sine tone"])
    # Measured 0.42 against 0.21, and 0.64 against 0.31.
    assert white @ noise > white @ sine + 0.1
    assert clean @ sine > clean @ noise + 0.1


def test_audio_at_another_rate_is_refused() -> None:
    with pytest.raises(ValueError, match="48000 Hz"):
        get_clap().embed_audio(np.zeros(44100), 44100)
