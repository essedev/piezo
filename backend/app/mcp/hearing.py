"""The features of a render told to a model: a few readable lines, a compact digest for lists,
and the guide to every value with its unit (app/render/features.py measures them)."""

from typing import Any

FEATURE_GUIDE = {
    "level": "rms_dbfs and peak_dbfs: loudness in dB relative to full scale (0 is the "
    "loudest, -60 is near silence); loudest_dbfs: the loudest 43 ms; clipped_ratio: share of "
    "samples at full scale (above 0.001 it distorts); sounding_ratio: share of time above "
    "-60 dBFS; silent: nothing above -60 dBFS at all.",
    "brightness": "centroid_hz: the spectrum's center of mass, higher is brighter (a sine "
    "is its pitch, a dark bass a few hundred Hz, a bright lead 2000 Hz and up); rolloff_hz: "
    "below it lies 85% of the energy.",
    "roughness": "value: modulation depth at 20 to 150 Hz, the buzz of beating partials: 0 "
    "smooth, about 0.15 white noise, 0.3 to 0.5 a low sawtooth or two detuned oscillators; "
    "flatness: 0 a tone, 1 white noise.",
    "attack": "attack_ms: median time from 10% to 90% of the level after each onset; under 10 "
    "ms is a click or a pluck, over 200 ms a swell; onsets: how many sounds start; "
    "onset_times_s: when each one starts, in seconds from the start of the render.",
    "register": "pitch_hz, pitch_midi and pitch_name (C4 is middle C, MIDI 60): the median "
    "pitch; low_midi and high_midi: the range of the middle 80%; voiced_ratio: share of "
    "sounding time with a clear pitch. No pitch for chords and noise.",
    "mode": "tonic and mode (major or minor) of the best matching key profile "
    "(Krumhansl-Kessler) on the pitch classes heard; correlation: how well it fits (0.6 and "
    "up); clarity: margin over the other mode, mode is null below 0.05, as for one note.",
    "tempo": "bpm: the moment's own tempo (source moment), the pulse of the notes played on "
    "a keyboard (source notes) or of the onsets in the audio (source audio); onset_rate_hz: "
    "sounds starting per second.",
}


def _round(value: Any, digits: int = 0) -> Any:
    return None if value is None else round(value, digits) if digits else round(value)


def hearing(features: dict[str, Any]) -> list[str]:
    """The features in a few plain sentences, the first things to look at."""
    level = features["level"]
    if level["silent"]:
        return ["Silent: nothing above -60 dBFS. Check the path to the output with check_patch."]
    lines = [
        f"Level {_round(level['rms_dbfs'], 1)} dBFS RMS, peak {_round(level['peak_dbfs'], 1)} "
        f"dBFS, sounding {round(100 * level['sounding_ratio'])}% of the time."
    ]
    if level["clipped_ratio"] > 0.001:
        lines.append(
            f"Clipping: {round(100 * level['clipped_ratio'], 1)}% of samples at full scale; "
            "lower a level or the output volume."
        )
    brightness, roughness = features["brightness"], features["roughness"]
    lines.append(
        f"Brightness: centroid {_round(brightness['centroid_hz'])} Hz; roughness "
        f"{roughness['value']}, flatness {roughness['flatness']}."
    )
    register = features["register"]
    if register["pitch_name"] is not None:
        lines.append(
            f"Pitch {register['pitch_name']} ({register['pitch_hz']} Hz, MIDI "
            f"{register['pitch_midi']}), range MIDI {register['low_midi']} to "
            f"{register['high_midi']}."
        )
    else:
        lines.append("No single clear pitch (a chord, noise or a sound without pitch).")
    mode = features["mode"]
    if mode["mode"] is not None:
        lines.append(f"Key {mode['tonic']} {mode['mode']} (clarity {mode['clarity']}).")
    elif mode["tonic"] is not None:
        lines.append(f"Centered on {mode['tonic']}, neither clearly major nor minor.")
    attack, tempo = features["attack"], features["tempo"]
    if attack["attack_ms"] is not None:
        lines.append(f"Attack {attack['attack_ms']} ms over {attack['onsets']} onset(s).")
    # A tempo that was given is no news: only one that was heard says something.
    if tempo["bpm"] is not None and tempo["source"] != "moment":
        lines.append(f"Tempo {tempo['bpm']} BPM (from the {tempo['source']}).")
    return lines


def digest(features: dict[str, Any]) -> dict[str, Any]:
    """The key measures in one flat object, for lists of moments."""
    mode = features["mode"]
    return {
        "silent": features["level"]["silent"],
        "rms_dbfs": features["level"]["rms_dbfs"],
        "centroid_hz": features["brightness"]["centroid_hz"],
        "roughness": features["roughness"]["value"],
        "attack_ms": features["attack"]["attack_ms"],
        "pitch_name": features["register"]["pitch_name"],
        "key": f"{mode['tonic']} {mode['mode']}" if mode["mode"] else None,
        "bpm": features["tempo"]["bpm"],
    }
