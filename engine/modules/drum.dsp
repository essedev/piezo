// The Drum: a percussion voice struck on the rising edge of a gate. A sine body that falls in
// pitch, plus seeded noise: from kick to tom, snare and hat-like hits.
declare name "drum";
declare piezo_label "Tamburo";
declare piezo_kind "percussione";
declare piezo_jargon "drum voice";
declare piezo_family "sound";
declare piezo_behavior "passive";
declare piezo_inputs "gate=Gate:gate,pitch=Altezza:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");

// si.smoo, but starting at the knob's value instead of rising from 0: a hit on the very first
// sample already has its decay, level and color.
smooth = si.smooth((1 - 44.1 / ma.SR) * 1');

tune = hslider("[0]tune[label:Intonazione][unit:st]", -24, -48, 24, 0.01) : smooth;
decay = hslider("[1]decay[label:Durata][unit:s][scale:log]", 0.4, 0.02, 4, 0.001) : smooth;
sweep = hslider("[2]sweep[label:Caduta]", 0.4, 0, 1, 0.001) : smooth;
noise_mix = hslider("[3]noise[label:Rumore]", 0, 0, 1, 0.001) : smooth;
tone = hslider("[4]tone[label:Tono]", 0.5, 0, 1, 0.001) : smooth;
level = hslider("[5]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;
seed = hslider("[6]seed[label:Seme]", 1, 0, 9999, 1);

// At full sweep the hit starts four octaves above the pitch it settles on.
SWEEP_OCTAVES = 4;
// The noise, band-passed, at about this RMS before its envelope.
NOISE_RMS = 0.35;

process(gate, pitch) = (body * (1 - noise_mix) + rattle * noise_mix) * level
with {
  hit = (gate > 0.5) > (gate' > 0.5);
  // 1 on the hit, then a fall of 60 dB in the given time (0 before the first hit).
  strike(t60) = hit : max ~ *(0.001 ^ (1 / (t60 * ma.SR)));
  amp = strike(decay);
  // The pitch falls back faster than the sound fades.
  fall = strike(0.3 * decay);

  f = 261.6256 * 2 ^ (pitch + tune / 12 + sweep * SWEEP_OCTAVES * fall) : min(0.45 * ma.SR);
  // The phase starts over at every hit, so every hit has the same punch.
  phase = (+(f / ma.SR) : ma.frac) ~ *(1 - hit);
  // Tone drives the sine into a soft saturation: rounder at 0, rougher at 1.
  drive = 1 + 4 * tone * tone;
  body = sin(2 * ma.PI * phase) * drive : ma.tanh : /(ma.tanh(drive)) : *(amp);

  // Deterministic, as in the Tide: the same seed rattles the same way in every host.
  noise = (+(12345 + 2 * int(seed)) ~ *(1103515245)) / 2147483647.0;
  // Two octaves of noise from low (a brush, a snare's body) to high (a hat's sizzle).
  low = 300 * 2 ^ (tone * 5.3) : min(0.4 * ma.SR);
  high = low * 4 : min(0.45 * ma.SR);
  // Uniform noise has an RMS of 1/sqrt(3); a band keeps the share of it that it spans.
  band_gain = NOISE_RMS * sqrt(3) / sqrt(2 * (high - low) / ma.SR);
  // The noise fades twice as fast as the body: a snare's wires rattle mostly at the hit.
  rattle = noise : fi.highpass(2, low) : fi.lowpass(2, high) : *(band_gain * amp * amp);
};
