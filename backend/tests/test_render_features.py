"""The audio features on signals whose answer is known: pitch, mode, roughness, level, attack,
tempo. Pure functions, no engine and no database."""

from typing import Any

import numpy as np
import pytest

from app.render.features import measure

RATE = 48000
T = np.arange(RATE * 4) / RATE


def saw(freq: float) -> np.ndarray[Any, np.dtype[np.float64]]:
    result: np.ndarray[Any, np.dtype[np.float64]] = 2 * ((T * freq) % 1) - 1
    return result


def sine(freq: float, level: float = 0.5) -> np.ndarray[Any, np.dtype[np.float64]]:
    result: np.ndarray[Any, np.dtype[np.float64]] = level * np.sin(2 * np.pi * freq * T)
    return result


def arpeggio(freqs: list[float], step: float = 0.25) -> np.ndarray[Any, np.dtype[np.float64]]:
    """A sawtooth arpeggio over the four seconds, one note per step."""
    out = np.zeros_like(T)
    for i, start in enumerate(np.arange(0, 4, step)):
        held = (start <= T) & (step * 0.9 + start > T)
        out[held] = 0.3 * (2 * ((T[held] * freqs[i % len(freqs)]) % 1) - 1)
    return out


def features(signal: np.ndarray[Any, np.dtype[np.float64]], **extra: Any) -> dict[str, Any]:
    mono = signal.astype(np.float32)
    return measure(mono, mono, RATE, **extra)


def test_a_sine_has_its_pitch_no_roughness_and_no_mode() -> None:
    measured = features(sine(440))
    assert measured["register"]["pitch_name"] == "A4"
    assert measured["register"]["pitch_midi"] == pytest.approx(69, abs=0.1)
    assert measured["brightness"]["centroid_hz"] == pytest.approx(440, abs=5)
    assert measured["roughness"]["value"] < 0.01
    assert measured["roughness"]["flatness"] < 0.01
    # One note fits major and minor alike.
    assert (measured["mode"]["tonic"], measured["mode"]["mode"]) == ("A", None)
    assert measured["level"]["rms_dbfs"] == pytest.approx(-9.03, abs=0.05)
    assert measured["level"]["peak_dbfs"] == pytest.approx(-6.02, abs=0.05)
    assert measured["level"]["silent"] is False


@pytest.mark.parametrize(
    ("freqs", "tonic", "mode"),
    [
        ([220.0, 261.63, 329.63, 440.0], "A", "minor"),
        ([261.63, 329.63, 392.0, 523.25], "C", "major"),
        ([146.83, 174.61, 220.0, 293.66], "D", "minor"),
    ],
)
def test_arpeggios_tell_their_key_and_mode(freqs: list[float], tonic: str, mode: str) -> None:
    measured = features(arpeggio(freqs))
    assert (measured["mode"]["tonic"], measured["mode"]["mode"]) == (tonic, mode)
    assert measured["mode"]["clarity"] > 0.1


def test_roughness_orders_smooth_buzzy_and_beating_sounds() -> None:
    def rough(signal: np.ndarray[Any, np.dtype[np.float64]]) -> float:
        value: float = features(signal)["roughness"]["value"]
        return value

    smooth, high_saw = rough(sine(440)), rough(0.3 * saw(880))
    low_saw, beating = rough(0.3 * saw(55)), rough(sine(440, 0.25) + sine(460, 0.25))
    tremolo = rough((1 + np.cos(2 * np.pi * 4 * T)) * sine(1000, 0.3))
    assert max(smooth, high_saw, tremolo) < 0.05
    assert low_saw > 0.3 and beating > 0.3


def test_noise_is_flat_and_has_no_pitch_or_key() -> None:
    measured = features(0.2 * np.random.default_rng(7).standard_normal(len(T)))
    assert measured["roughness"]["flatness"] > 0.4
    assert measured["register"]["pitch_hz"] is None
    assert measured["mode"]["mode"] is None
    assert measured["brightness"]["centroid_hz"] > 8000


def test_silence_says_so_and_measures_nothing() -> None:
    measured = features(np.zeros_like(T))
    assert measured["level"]["silent"] is True
    assert measured["level"]["sounding_ratio"] == 0
    for group, value in [
        ("brightness", "centroid_hz"),
        ("roughness", "value"),
        ("register", "pitch_hz"),
        ("mode", "tonic"),
        ("attack", "attack_ms"),
        ("tempo", "bpm"),
    ]:
        assert measured[group][value] is None, group


def test_clipping_is_counted() -> None:
    measured = features(np.clip(1.5 * np.sin(2 * np.pi * 220 * T), -1, 1))
    assert measured["level"]["clipped_ratio"] > 0.3
    assert measured["level"]["peak_dbfs"] == pytest.approx(0, abs=0.01)


def test_attack_is_the_rise_from_ten_to_ninety_percent() -> None:
    # Notes every second rising linearly over 200 ms: 10% to 90% takes 160 ms.
    ramp = np.zeros_like(T)
    for start in range(4):
        local = T - start - 0.1
        ramp += np.where((local >= 0) & (local < 0.8), np.clip(local / 0.2, 0, 1), 0)
    measured = features(ramp * sine(330))
    assert measured["attack"]["onsets"] == 4
    assert measured["attack"]["attack_ms"] == pytest.approx(160, abs=12)


def test_a_low_note_is_one_sound_and_not_one_per_wave() -> None:
    # Two kicks at 31 Hz over a faint wash, fading: so low that the envelope
    # follows the wave itself.
    kicks = np.zeros_like(T)
    for start in (0.5, 1.5):
        local = T - start
        kicks += np.where(local >= 0, np.exp(-local * 2) * np.sin(2 * np.pi * 31 * local), 0)
    wash = 0.004 * np.sin(2 * np.pi * 311 * T) * (T >= 0.5)
    measured = features(0.6 * kicks + wash)
    assert measured["attack"]["onset_times_s"] == pytest.approx([0.5, 1.5], abs=0.01)


def test_tempo_from_the_moment_the_notes_or_the_audio() -> None:
    gated = np.where((T % 0.5) < 0.15, sine(220), 0.0)
    from_audio = features(gated)["tempo"]
    assert from_audio["source"] == "audio"
    assert from_audio["bpm"] == pytest.approx(120, abs=1)
    assert from_audio["onset_rate_hz"] == pytest.approx(2, abs=0.2)
    starts = [i * 0.4 for i in range(10)]
    from_notes = features(gated, note_starts=starts)["tempo"]
    assert (from_notes["source"], from_notes["bpm"]) == ("notes", pytest.approx(150, abs=1))
    given = features(gated, note_starts=starts, tempo_bpm=93.0)["tempo"]
    assert (given["source"], given["bpm"]) == ("moment", 93.0)
