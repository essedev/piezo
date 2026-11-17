"""The backend's one CLAP, loaded on first use and kept for the life of the process.

Without the model files, or with files that do not load, everything that needs CLAP raises
ClapUnavailable and the reason is logged once: renders still succeed without an embedding, and
`python -m app.render.cli embed-missing` fills them in once the model is there (after a restart
of the backend, which tries to load it only once).
"""

import asyncio
import logging
import threading

import numpy as np
from numpy.typing import NDArray

from app.clap.encoder import Clap, ClapUnavailable
from app.core.config import get_settings

log = logging.getLogger(__name__)

_lock = threading.Lock()
_loaded: Clap | None = None
_failure: str | None = None


def get_clap() -> Clap:
    """The loaded model, loading it if this is the first call; ClapUnavailable otherwise."""
    global _loaded, _failure
    with _lock:
        if _loaded is None and _failure is None:
            directory = get_settings().clap_dir
            try:
                _loaded = Clap(directory)
                log.info("CLAP loaded from %s", directory)
            except ClapUnavailable as error:
                _failure = str(error)
                log.error("CLAP unavailable, renders get no embedding: %s", _failure)
            except Exception as error:
                # onnxruntime reports a corrupt or incompatible file with its own exception
                # types: any of them means the same thing here, a backend without CLAP.
                _failure = f"CLAP model in {directory} does not load: {error}"
                log.exception("CLAP unavailable, renders get no embedding")
        if _loaded is None:
            raise ClapUnavailable(_failure)
        return _loaded


def forget() -> None:
    """Drops the loaded model or the remembered failure: the next call loads again (tests)."""
    global _loaded, _failure
    with _lock:
        _loaded = None
        _failure = None


async def text_embedding(text: str) -> NDArray[np.float32]:
    """The unit embedding of one description, computed off the event loop."""

    def embed() -> NDArray[np.float32]:
        vector: NDArray[np.float32] = get_clap().embed_texts([text])[0]
        return vector

    return await asyncio.to_thread(embed)
