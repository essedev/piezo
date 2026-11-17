"""CLAP's two encoders in onnxruntime: unit vectors of 512 numbers for audio and for text, in one
space where the cosine says how well a description fits a sound.

The files come from scripts/export_clap.py (make clap in development, a stage of
deploy/Dockerfile in production): the two encoders, the tokenizer and a manifest that names the
checkpoint and the export they come from. The embeddings match transformers on torch within
1e-5 of cosine (docs/ARCHITECTURE.md#Decisioni chiave).
"""

import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
from numpy.typing import NDArray
from tokenizers import Tokenizer

from app.clap import EXPORT_VERSION, MODEL_ID, REVISION, mel

FILES = ("audio.onnx", "text.onnx", "tokenizer.json", "manifest.json")
# RoBERTa's positions; longer descriptions are cut, not refused.
MAX_TEXT_TOKENS = 512
# The backend shares its server with other services: two cores are enough for an embedding
# per render (about 0.2 s for a minute of audio).
THREADS = 2
_PAD_ID = 1


class ClapUnavailable(Exception):
    """The model files are missing, stale or do not load; the message says what to do."""


def _session(path: Path, threads: int) -> ort.InferenceSession:
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    # Measured on linux/amd64: prepacked weights are a second copy of the weights, and the
    # arena keeps a run's buffers after it; without them the process holds about 700 MB, not
    # 1 GB, for the same speed.
    options.add_session_config_entry("session.disable_prepacking", "1")
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False
    return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def _unit(vectors: NDArray[np.float32]) -> NDArray[np.float32]:
    norms = np.linalg.norm(vectors, axis=-1, keepdims=True)
    return (vectors / np.maximum(norms, 1e-12)).astype(np.float32)


def check_manifest(directory: Path) -> None:
    """ClapUnavailable unless `directory` holds the export this code expects."""
    missing = [name for name in FILES if not (directory / name).is_file()]
    if missing:
        raise ClapUnavailable(
            f"CLAP model files missing in {directory} ({', '.join(missing)}): run `make clap`"
        )
    manifest = json.loads((directory / "manifest.json").read_text())
    expected = {"model": MODEL_ID, "revision": REVISION, "export_version": EXPORT_VERSION}
    found = {key: manifest.get(key) for key in expected}
    if found != expected:
        raise ClapUnavailable(
            f"CLAP model in {directory} is {found}, this code wants {expected}: run `make clap`"
        )


class Clap:
    """The loaded encoders; safe to call from several threads at once."""

    def __init__(self, directory: Path, threads: int = THREADS) -> None:
        check_manifest(directory)
        self.audio = _session(directory / "audio.onnx", threads)
        self.text = _session(directory / "text.onnx", threads)
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.enable_truncation(MAX_TEXT_TOKENS)
        self.tokenizer.enable_padding(pad_id=_PAD_ID, pad_token="<pad>")

    def embed_audio(self, mono: NDArray[np.floating], sample_rate: int) -> NDArray[np.float32]:
        """The unit embedding of mono audio at CLAP's rate, 48 kHz like every render.

        Audio longer than 10 s is cut into evenly spaced windows (app/clap/mel.py): their unit
        embeddings are averaged and the mean scaled back to unit length.
        """
        if sample_rate != mel.SAMPLE_RATE:
            raise ValueError(f"CLAP takes {mel.SAMPLE_RATE} Hz audio, not {sample_rate} Hz")
        windows = self.audio.run(None, {"input_features": mel.features(mono)})[0]
        return _unit(_unit(np.asarray(windows, dtype=np.float32)).mean(axis=0))

    def embed_texts(self, texts: list[str]) -> NDArray[np.float32]:
        """The unit embeddings of some descriptions, one row each. CLAP was trained on English
        captions: other languages match far worse."""
        encoded = self.tokenizer.encode_batch(texts)
        ids = np.array([e.ids for e in encoded], dtype=np.int64)
        mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
        vectors = self.text.run(None, {"input_ids": ids, "attention_mask": mask})[0]
        return _unit(np.asarray(vectors, dtype=np.float32))
