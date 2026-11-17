"""The input of CLAP's audio encoder: log-mel spectrograms of 10 s windows of mono 48 kHz audio.

A port of ClapFeatureExtractor of transformers (truncation "rand_trunc", padding "repeatpad",
the configuration of laion/clap-htsat-unfused) to plain numpy, without its random crop: audio
longer than a window is cut into evenly spaced full windows, so the same audio always gives the
same embedding. scripts/export_clap.py checks it against transformers.

Adapted from transformers (Apache-2.0), src/transformers/models/clap/feature_extraction_clap.py
and src/transformers/audio_utils.py: https://github.com/huggingface/transformers
"""

import numpy as np
from numpy.typing import NDArray

SAMPLE_RATE = 48000
WINDOW_SAMPLES = 10 * SAMPLE_RATE
N_FFT = 1024
HOP = 480
N_MELS = 64
F_MIN_HZ = 50.0
F_MAX_HZ = 14000.0
# Frames of one window: the signal is padded by half an FFT on both sides.
FRAMES = 1 + WINDOW_SAMPLES // HOP


def _hz_to_mel(hz: NDArray[np.float64]) -> NDArray[np.float64]:
    # Slaney's scale, as librosa: linear below 1 kHz, logarithmic above.
    log_step = 27.0 / np.log(6.4)
    above = 15.0 + np.log(np.maximum(hz, 1e-12) / 1000.0) * log_step
    return np.where(hz >= 1000.0, above, 3.0 * hz / 200.0)


def _mel_to_hz(mel: NDArray[np.float64]) -> NDArray[np.float64]:
    log_step = np.log(6.4) / 27.0
    return np.where(mel >= 15.0, 1000.0 * np.exp(log_step * (mel - 15.0)), 200.0 * mel / 3.0)


def mel_filters() -> NDArray[np.float64]:
    """Triangular filters from FFT bins to mel bands, area-normalized (Slaney): (513, 64)."""
    edges_mel = np.linspace(
        _hz_to_mel(np.array(F_MIN_HZ)), _hz_to_mel(np.array(F_MAX_HZ)), N_MELS + 2
    )
    edges = _mel_to_hz(edges_mel)
    bins = np.linspace(0, SAMPLE_RATE // 2, N_FFT // 2 + 1)
    widths = np.diff(edges)
    slopes = edges[None, :] - bins[:, None]
    down = -slopes[:, :-2] / widths[:-1]
    up = slopes[:, 2:] / widths[1:]
    triangles = np.maximum(0.0, np.minimum(down, up))
    return triangles * (2.0 / (edges[2:] - edges[:-2]))[None, :]


_FILTERS = mel_filters()
# Periodic Hann window, as transformers' window_function.
_WINDOW = np.hanning(N_FFT + 1)[:-1]


def log_mel(window: NDArray[np.float64]) -> NDArray[np.float64]:
    """Power mel spectrogram in dB of one window of WINDOW_SAMPLES samples: (FRAMES, N_MELS)."""
    padded = np.pad(window, N_FFT // 2, mode="reflect")
    count = 1 + (len(padded) - N_FFT) // HOP
    step = padded.strides[0]
    frames = np.lib.stride_tricks.as_strided(padded, (count, N_FFT), (step * HOP, step))
    power = np.abs(np.fft.rfft(frames * _WINDOW, axis=1)) ** 2
    return 10.0 * np.log10(np.maximum(power @ _FILTERS, 1e-10))


def repeat_pad(samples: NDArray[np.float64]) -> NDArray[np.float64]:
    """Audio shorter than a window, repeated whole as many times as it fits, then zero-padded."""
    repeats = WINDOW_SAMPLES // len(samples)
    tiled = np.tile(samples, repeats)
    return np.pad(tiled, (0, WINDOW_SAMPLES - len(tiled)))


def window_starts(length: int) -> list[int]:
    """Where the windows of `length` samples start: one for audio up to 10 s, otherwise the
    fewest full windows that cover it, evenly spaced (they overlap a little)."""
    if length <= WINDOW_SAMPLES:
        return [0]
    count = -(-length // WINDOW_SAMPLES)
    return [round(i * (length - WINDOW_SAMPLES) / (count - 1)) for i in range(count)]


def features(mono: NDArray[np.floating]) -> NDArray[np.float32]:
    """The encoder's input for mono 48 kHz audio: (windows, 1, FRAMES, N_MELS) float32."""
    if len(mono) == 0:
        raise ValueError("no samples to embed")
    samples = np.asarray(mono, dtype=np.float64)
    mels = []
    for start in window_starts(len(samples)):
        window = samples[start : start + WINDOW_SAMPLES]
        mels.append(log_mel(repeat_pad(window) if len(window) < WINDOW_SAMPLES else window))
    return np.stack(mels).astype(np.float32)[:, None]
