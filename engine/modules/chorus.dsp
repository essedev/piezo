// The Flock: three short delays per side, each swayed by its own slow sine, play the sound as a
// small ensemble slightly out of tune and out of time. Phases are spread across the two sides.
declare name "chorus";
declare piezo_label "Stormo";
declare piezo_kind "coro";
declare piezo_jargon "chorus / ensemble";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Sinistra:audio,in_right=Destra:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";
declare piezo_normals "in_right=in";

import("stdfaust.lib");
import("piezo.lib");

rate = hslider("[1]rate[label:Velocità][unit:Hz][scale:log]", 0.4, 0.02, 8, 0.001) : smooth;
depth = hslider("[2]depth[label:Profondità]", 0.4, 0, 1, 0.001) : smooth;
delay = hslider("[3]delay[label:Ritardo][unit:ms][scale:log]", 12, 2, 40, 0.01) : smooth;
feedback = hslider("[4]feedback[label:Ritorno]", 0, 0, 0.9, 0.001) : smooth;
mix = hslider("[5]mix[label:Mix]", 0.5, 0, 1, 0.001) : smooth;

// 40 ms swung up by half at 96 kHz fits.
MAX = 8192;
VOICES = 3;

// One shared phasor: every voice reads it at its own offset, so the phases stay spread.
phase = (+(rate / ma.SR) : ma.frac) ~ _;

// A voice: the delay sways by up to half of itself around the base. What returns is bounded by
// tanh, so feedback can never run away.
voice(offset) = (+ : de.fdelay(MAX, samples)) ~ (*(feedback) : ma.tanh)
with {
  sway = sin(2 * ma.PI * ma.frac(phase + offset));
  samples = delay * (1 + 0.5 * depth * sway) * ma.SR / 1000 : max(1) : min(MAX - 2);
};

// The three voices of a side, a third of a cycle apart; the right side sits a sixth further on.
side(offset, x) = x * (1 - mix) + wet * mix
with {
  wet = x <: par(v, VOICES, voice(v / VOICES + offset)) :> *(0.5);
};

process(l, r) = side(0, l), side(1 / 6, r);
