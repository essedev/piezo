// The Tide: a slow oscillator for control, from -1 to 1. Its shape morphs from sine through
// triangle, saw and square to a smooth random walk; a gate on reset restarts the cycle.
declare name "lfo";
declare piezo_label "Marea";
declare piezo_kind "oscillatore lento";
declare piezo_jargon "LFO";
declare piezo_family "modulation";
declare piezo_behavior "active";
declare piezo_inputs "reset=Reset:gate";
declare piezo_outputs "out=Uscita:control";

import("stdfaust.lib");
import("piezo.lib");

rate = hslider("[0]rate[label:Velocità][unit:Hz][scale:log]", 0.5, 0.01, 20, 0.001);
shape = hslider("[1]shape[label:Forma]", 0, 0, 1, 0.001) : smooth;
amount = hslider("[2]amount[label:Ampiezza]", 1, 0, 1, 0.001) : smooth;
seed = hslider("[3]seed[label:Seme]", 1, 0, 9999, 1);

process(reset) = wave * amount
with {
  restart = (reset > 0.5) > (reset' > 0.5);
  // The phase, 0 to 1, back to the start on a rising edge of reset.
  phase = (_ + rate / ma.SR : ma.frac) ~ *(1 - restart);
  // A new cycle, and the very first sample, so the random walk has a target from the start.
  cycle = (phase < phase') | (1 - 1');

  sine = sin(2 * ma.PI * phase);
  triangle = 4 * abs(ma.frac(phase + 0.75) - 0.5) - 1;
  saw = 2 * ma.frac(phase + 0.5) - 1;
  square = select2(phase < 0.5, -1, 1);
  // Deterministic: the same seed walks the same way in every host. An odd increment keeps the
  // generator's full period whatever the seed.
  noise = (+(12345 + 2 * int(seed)) ~ *(1103515245)) / 2147483647.0;
  target = ba.sAndH(cycle, noise);
  previous = ba.sAndH(cycle, target');
  random = previous + (target - previous) * (1 - cos(ma.PI * phase)) / 2;

  // Each shape weighs by its distance from the knob: 0, 0.25, 0.5, 0.75, 1.
  at(k) = max(0, 1 - abs(shape * 4 - k));
  wave = sine * at(0) + triangle * at(1) + saw * at(2) + square * at(3) + random * at(4);
};
