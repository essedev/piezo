// The String: a Karplus-Strong plucked string. A rising gate throws a seeded burst of noise
// into a tuned delay loop, which rings at the V/oct pitch and fades as a real string does.
declare name "pluck";
declare piezo_label "Corda";
declare piezo_kind "corda pizzicata";
declare piezo_jargon "Karplus-Strong string";
declare piezo_family "sound";
declare piezo_behavior "passive";
declare piezo_inputs "pitch=Altezza:control,gate=Gate:gate";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");

// si.smoo, but starting at the knob's value instead of rising from 0: a hit on the very first
// sample already has its decay, level and color.
smooth = si.smooth((1 - 44.1 / ma.SR) * 1');

tune = hslider("[0]tune[label:Intonazione][unit:st]", 0, -24, 24, 0.01) : smooth;
decay = hslider("[1]decay[label:Durata][unit:s][scale:log]", 3, 0.05, 30, 0.01) : smooth;
brightness = hslider("[2]brightness[label:Brillantezza]", 0.5, 0, 1, 0.001) : smooth;
position = hslider("[3]position[label:Posizione]", 0.2, 0.05, 0.5, 0.001) : smooth;
level = hslider("[4]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;
seed = hslider("[5]seed[label:Seme]", 1, 0, 9999, 1);

// The loop holds one period: 8192 samples reach 16 Hz at 96 kHz.
MAX = 8192;
// Measured over seeds, pitches and brightness: a pluck at full level peaks near 0.85.
GAIN = 0.42;

process(pitch, gate) = excitation : string : fi.dcblocker : *(level * GAIN)
with {
  f = 261.6256 * 2 ^ (pitch + tune / 12);
  // One period in samples, kept where the interpolator stays accurate.
  period = ma.SR / max(f, 1) : max(8) : min(MAX - 8);
  played = ma.SR / period;

  hit = (gate > 0.5) > (gate' > 0.5);
  // Samples since the last hit (1 on the hit), and whether there was one at all.
  since = (+(1) : min(1e7)) ~ *(1 - hit);
  armed = hit : max ~ _;
  burst_length = ba.sAndH(hit, period);

  // Deterministic, as in the Tide: the same seed plucks the same way in every host.
  noise = (+(12345 + 2 * int(seed)) ~ *(1103515245)) / 2147483647.0;
  // One period of noise, darker as the brightness falls, then a comb for the pluck position:
  // plucked at a fraction of the string, the harmonics with a node there are missing. The
  // gain makes up for the share of the noise the low-pass removes, so dark is not quieter.
  cutoff = min(played * 2 ^ (1 + 7 * brightness), 0.45 * ma.SR);
  burst = noise * armed * (since <= burst_length) : fi.lowpass(1, cutoff)
    : *(sqrt(0.45 * ma.SR / cutoff));
  excitation = burst - (burst : de.fdelay(MAX, position * burst_length));

  // The loop filter [a, 1-2a, a]: linear phase, exactly one sample of delay at every
  // frequency, so it damps the highs without detuning; its gain never exceeds 1.
  a = 0.25 * (1 - 0.95 * brightness);
  loss(x) = a * x + (1 - 2 * a) * x' + a * x'';
  // The gain per period that fades the fundamental by 60 dB in the decay time, corrected for
  // what the loop filter already takes from it; below 1, so the loop is stable at any setting.
  w = 2 * ma.PI / period;
  filter_gain = 1 - 2 * a * (1 - cos(w));
  g = 0.001 ^ (1 / (played * decay)) / filter_gain : min(0.99995);
  // Delay, filter and the feedback sample make one period; Lagrange interpolation tunes it.
  string = (+ : de.fdelay3(MAX, period - 2) : loss) ~ *(g);
};
