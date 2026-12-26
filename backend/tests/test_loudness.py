"""Loudness and balance of a render (docs/features/songs.md #Equilibrio del mix): LUFS against
the standard's reference tone, the share of energy per band, the warnings, and a mix brought to
a loudness target under its limiter."""

import math

import numpy as np
import pytest

from app.render.loudness import balance_warnings, band_shares, loudness_lufs
from app.songs.mixing import master

RATE = 48000


def tone(hz: float, dbfs: float, seconds: float = 3.0) -> np.ndarray:
    t = np.arange(int(RATE * seconds)) / RATE
    return (10 ** (dbfs / 20) * np.sin(2 * math.pi * hz * t)).astype(np.float32)


def test_a_reference_tone_measures_as_the_standard_says() -> None:
    # ITU-R BS.1770: a 997 Hz tone at -23 dBFS in both channels is -23 LUFS.
    a = tone(997, -23)
    assert loudness_lufs(a, a, RATE) == pytest.approx(-23.0, abs=0.05)
    # 6 dB more signal is 6 LU more loudness; silence and a too short render have none.
    b = tone(997, -17)
    assert loudness_lufs(b, b, RATE) == pytest.approx(-17.0, abs=0.05)
    silent = np.zeros(RATE, dtype=np.float32)
    assert loudness_lufs(silent, silent, RATE) is None
    short = tone(997, -20, 0.2)
    assert loudness_lufs(short, short, RATE) is None


def test_bands_tell_a_bass_from_a_bell() -> None:
    low = tone(60, -12)
    bands = band_shares(low, low, RATE)
    assert bands is not None and bands["bass"] > 99
    mixed = low + tone(3000, -12)
    bands = band_shares(mixed, mixed, RATE)
    assert bands is not None
    assert bands["bass"] == pytest.approx(50, abs=1) and bands["presence"] == pytest.approx(
        50, abs=1
    )
    assert sum(bands.values()) == pytest.approx(100, abs=0.5)


def test_warnings_name_what_sounds_off() -> None:
    dark_and_heavy = {"bass": 85.0, "low_mid": 14.0, "mid": 1.0, "presence": 0.0, "air": 0.0}
    codes = [w["code"] for w in balance_warnings(dark_and_heavy, -20.0)]
    assert codes == ["bass_heavy", "dark", "quiet"]
    fine = {"bass": 45.0, "low_mid": 30.0, "mid": 15.0, "presence": 8.0, "air": 2.0}
    assert balance_warnings(fine, -11.0) == []
    assert [w["code"] for w in balance_warnings(fine, -5.0)] == ["loud"]
    # A bed under a voice asks for a quiet mix, and gets no warning for reaching it.
    assert balance_warnings(fine, -18.0, -18.0) == []
    assert [w["code"] for w in balance_warnings(fine, -17.0, -13.0)] == ["under_target"]


def test_a_mix_is_brought_to_its_target_under_the_ceiling() -> None:
    quiet = tone(220, -30) + tone(1500, -36)
    left, right = master(quiet, quiet, RATE, None, -12.0)
    assert loudness_lufs(left, right, RATE) == pytest.approx(-12.0, abs=0.3)
    # A target always limits: at -1 dBFS when the song sets no ceiling.
    assert np.abs(left).max() <= 10 ** (-1 / 20) + 1e-6
    # Without a target and a limiter the mix is untouched.
    same_left, _ = master(quiet, quiet, RATE, None, None)
    assert same_left is quiet
