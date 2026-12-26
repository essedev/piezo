// The Wave: a very short delay swept by a slow sine, from the jet of a flanger to the wobble of
// a vibrato. Mono in, stereo out: the right side sweeps a quarter cycle after the left.
declare name "moddelay";
declare piezo_label "Onda";
declare piezo_kind "ritardo modulato";
declare piezo_jargon "mod delay / flanger";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";

import("stdfaust.lib");
import("piezo.lib");

time = hslider("[1]time[label:Tempo][unit:ms][scale:log]", 3, 0.1, 30, 0.001) : smooth;
rate = hslider("[2]rate[label:Velocità][unit:Hz][scale:log]", 0.3, 0.02, 10, 0.001) : smooth;
depth = hslider("[3]depth[label:Profondità]", 0.6, 0, 1, 0.001) : smooth;
feedback = hslider("[4]feedback[label:Ritorno]", 0.5, -0.9, 0.9, 0.001) : smooth;
mix = hslider("[5]mix[label:Mix]", 0.5, 0, 1, 0.001) : smooth;

// 30 ms swung up by 90% at 96 kHz fits.
MAX = 8192;

phase = (+(rate / ma.SR) : ma.frac) ~ _;

// The delay swings between a tenth and almost twice the Time at full depth. What returns is
// bounded by tanh, so feedback near the ends cannot run away on a resonance.
side(offset, x) = x * (1 - mix) + wet * mix
with {
  sway = sin(2 * ma.PI * ma.frac(phase + offset));
  samples = time * (1 + 0.9 * depth * sway) * ma.SR / 1000 : max(0) : min(MAX - 2);
  wet = x : (+ : de.fdelay(MAX, samples)) ~ (*(feedback) : ma.tanh);
};

process(x) = side(0, x), side(0.25, x);
