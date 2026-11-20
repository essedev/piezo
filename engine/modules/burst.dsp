// The Hail: on each trigger, a quick run of gate pulses, like hailstones drumming on a roof.
// Accel squeezes or stretches the gaps along the run; a new trigger starts it again.
declare name "burst";
declare piezo_label "Grandine";
declare piezo_kind "raffica";
declare piezo_jargon "burst / ratchet generator";
declare piezo_family "time";
declare piezo_behavior "passive";
declare piezo_inputs "trigger=Trigger:gate";
declare piezo_outputs "out=Uscita:gate";

import("stdfaust.lib");

count = hslider("[0]count[label:Colpi]", 4, 1, 16, 1);
spacing = hslider("[1]spacing[label:Distanza][unit:s][scale:log]", 0.06, 0.005, 1, 0.001);
width = hslider("[2]width[label:Larghezza]", 0.5, 0.05, 0.95, 0.01);
accel = hslider("[3]accel[label:Accelerazione]", 0, -1, 1, 0.01);

// A trigger that lands on a high pulse drops the output for one sample, so what follows sees a
// new rising edge.
process(trigger) = pulse * (1 - rise * pulse')
with {
  rise = (trigger > 0.5) > (trigger' > 0.5);
  // The knobs are read at the trigger, so a knob or a cable moving during a run never cuts a
  // pulse short or opens one twice.
  total = ba.sAndH(rise, int(rint(count)));
  first = ba.sAndH(rise, spacing * ma.SR);
  wide = ba.sAndH(rise, width);
  // Each gap is the previous one times ratio, so the gap before the last pulse is the first
  // times 4^-accel whatever the count: positive speeds up, negative slows down.
  ratio = ba.sAndH(rise, pow(4, -accel / max(1, total - 2)));

  // The run as (pulse number from 1, 0 when idle; samples into its gap; the gap's length).
  // The time left over at the end of a gap carries into the next, so the run keeps its pace.
  step(k, t, g) = select2(rise, k2, 1), select2(rise, t2, 0), select2(rise, g2, first)
  with {
    t1 = t + 1;
    next = (k > 0) & (t1 >= g);
    k1 = k + next;
    k2 = select2(k1 > total, k1, 0);
    t2 = select2(next, t1, t1 - g) * (k2 > 0);
    g2 = select2(next, g, g * ratio);
  };
  run = step ~ si.bus(3);
  k = run : _, !, !;
  t = run : !, _, !;
  g = run : !, !, _;
  pulse = (k > 0) & (t < wide * g);
};
