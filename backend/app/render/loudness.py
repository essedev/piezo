"""How loud a render sounds and how its energy spreads over the spectrum (docs/features/songs.md
#Equilibrio del mix): integrated loudness in LUFS (ITU-R BS.1770-4: K-weighting, 400 ms blocks
with 75% overlap, absolute gate at -70 LUFS, relative gate 10 LU under), the share of energy in
five bands, and the warnings an agent balancing a mix needs.

The K-weighting is applied as its impulse response, one second long, by FFT convolution: the
same filter as the standard's two biquads to well under 0.01 dB, without a sample loop in Python.
"""

import math
from functools import cache

import numpy as np
from numpy.typing import NDArray

Floats = NDArray[np.floating]

# The standard's coefficients at 48 kHz, the rate of every render: a high shelf (the head) and
# a high-pass (the revised low-frequency B curve).
_SHELF = (
    (1.53512485958697, -2.69169618940638, 1.19839281085285),
    (-1.69065929318241, 0.73248077421585),
)
_HIGH_PASS = ((1.0, -2.0, 1.0), (-1.99004745483398, 0.99007225036621))
_RATE = 48000
_ABSOLUTE_GATE = -70.0
_RELATIVE_GATE = 10.0

# The bands of the balance, in Hz, with the name the report gives them.
BANDS: tuple[tuple[str, float, float], ...] = (
    ("bass", 20.0, 120.0),
    ("low_mid", 120.0, 500.0),
    ("mid", 500.0, 2000.0),
    ("presence", 2000.0, 8000.0),
    ("air", 8000.0, 20000.0),
)

# What the warnings call out, from listening to the first drafts and Berlin minimal (4/12/2026):
# rules of thumb for electronic music, to be tuned with the user's judgments.
BASS_HEAVY_SHARE = 65.0
DARK_SHARE = 5.0
QUIET_LUFS = -16.0
LOUD_LUFS = -7.0
TARGET_MISS_LU = 1.5


@cache
def _k_weighting_response() -> Floats:
    impulse = np.zeros(_RATE)
    impulse[0] = 1.0
    out = impulse
    for (b0, b1, b2), (a1, a2) in (_SHELF, _HIGH_PASS):
        filtered = np.empty_like(out)
        x1 = x2 = y1 = y2 = 0.0
        for i, x in enumerate(out):
            y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            filtered[i] = y
            x2, x1, y2, y1 = x1, x, y1, y
        out = filtered
    return out


def _k_weighted(signal: Floats) -> Floats:
    response = _k_weighting_response()
    size = 1 << math.ceil(math.log2(len(signal) + len(response)))
    spectrum = np.fft.rfft(signal, size) * np.fft.rfft(response, size)
    return np.fft.irfft(spectrum, size)[: len(signal)]


def loudness_lufs(left: Floats, right: Floats, sample_rate: int) -> float | None:
    """The integrated loudness of a stereo render, in LUFS; None when it is silent (or shorter
    than one 400 ms block)."""
    if sample_rate != _RATE:
        raise ValueError(f"loudness is measured at {_RATE} Hz, not {sample_rate}")
    block = int(0.4 * sample_rate)
    hop = int(0.1 * sample_rate)
    if len(left) < block:
        return None
    power = _k_weighted(left.astype(np.float64)) ** 2 + _k_weighted(right.astype(np.float64)) ** 2
    cumulative = np.concatenate(([0.0], np.cumsum(power)))
    starts = np.arange(0, len(power) - block + 1, hop)
    energy = (cumulative[starts + block] - cumulative[starts]) / block
    with np.errstate(divide="ignore"):
        loud = -0.691 + 10 * np.log10(energy)
    audible = energy[loud > _ABSOLUTE_GATE]
    if len(audible) == 0:
        return None
    relative = -0.691 + 10 * math.log10(float(audible.mean())) - _RELATIVE_GATE
    gated = energy[(loud > _ABSOLUTE_GATE) & (loud > relative)]
    return -0.691 + 10 * math.log10(float(gated.mean()))


def band_shares(left: Floats, right: Floats, sample_rate: int) -> dict[str, float] | None:
    """The share of the energy between 20 Hz and 20 kHz in each band, in percent; None when the
    render is silent."""
    mono = (left.astype(np.float64) + right.astype(np.float64)) / 2
    power = np.abs(np.fft.rfft(mono)) ** 2
    freqs = np.fft.rfftfreq(len(mono), 1 / sample_rate)
    total = float(power[(freqs >= 20) & (freqs < 20000)].sum())
    if total <= 0:
        return None
    return {
        name: round(100 * float(power[(freqs >= low) & (freqs < high)].sum()) / total, 1)
        for name, low, high in BANDS
    }


def balance_warnings(
    bands: dict[str, float] | None, lufs: float | None, target: float | None = None
) -> list[dict[str, str]]:
    """What sounds off in a mix, by the rules of thumb above: each with a code and what to do.
    With a loudness `target` the level is a choice, and only missing it by far is worth a word."""
    warnings: list[dict[str, str]] = []
    if bands is not None:
        if bands["bass"] > BASS_HEAVY_SHARE:
            warnings.append(
                {
                    "code": "bass_heavy",
                    "detail": f"{bands['bass']:g}% of the energy is under 120 Hz: the bass covers "
                    "the rest. Lower the bass and kick tracks, or their low end, before raising "
                    "the others.",
                }
            )
        above = bands["mid"] + bands["presence"] + bands["air"]
        if above < DARK_SHARE:
            warnings.append(
                {
                    "code": "dark",
                    "detail": f"only {above:.1f}% of the energy is above 500 Hz: the mix sounds "
                    "dull. Open the filters of the leads and hats, or give them more level.",
                }
            )
    if target is not None:
        if lufs is not None and lufs < target - TARGET_MISS_LU:
            warnings.append(
                {
                    "code": "under_target",
                    "detail": f"the mix is at {lufs:.1f} LUFS, not the {target:g} asked for: its "
                    "peaks keep the limiter busy. Lower the track that peaks most, a kick or an "
                    "impact.",
                }
            )
        return warnings
    if lufs is not None and lufs < QUIET_LUFS:
        warnings.append(
            {
                "code": "quiet",
                "detail": f"the mix is at {lufs:.1f} LUFS, quieter than released music (about "
                "-14 to -9): set the song's loudness_target.",
            }
        )
    if lufs is not None and lufs > LOUD_LUFS:
        warnings.append(
            {
                "code": "loud",
                "detail": f"the mix is at {lufs:.1f} LUFS: pushed this hard it loses its punch.",
            }
        )
    return warnings
