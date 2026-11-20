// The Honey: lets a control signal move only so fast, as honey slows whatever falls through it.
// Steps become glides, with their own times going up and coming down.
declare name "slew";
declare piezo_label "Miele";
declare piezo_kind "rallentatore";
declare piezo_jargon "slew limiter / lag / portamento";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:control";
declare piezo_outputs "out=Uscita:control";

import("stdfaust.lib");

// Smoothed from zero when the module starts: the floor keeps the first samples finite.
rise = hslider("[0]rise[label:Salita][unit:s][scale:log]", 0.1, 0.001, 10, 0.001) : si.smoo : max(0.001);
fall = hslider("[1]fall[label:Discesa][unit:s][scale:log]", 0.1, 0.001, 10, 0.001) : si.smoo : max(0.001);
shape = hslider("[2]shape[label:Forma][style:menu{'lineare':0;'esponenziale':1}]", 0, 0, 1, 1);

process(x) = step ~ _
with {
  step(y) = select2(shape, linear, exponential)
  with {
    up = x > y;
    // The share of the set time that one sample takes.
    k = 1 / (select2(up, fall, rise) * ma.SR);
    // Linear: one unit in the set time, whatever the jump; never past the input.
    linear = y + max(-k, min(k, x - y));
    // Exponential: a lag that covers 99% of any jump in the set time (ln 100 time constants).
    exponential = y + (x - y) * (1 - exp(-4.605170186 * k));
  };
};
