// The Hourglass: turns each gate into a new one of a set length after a set delay, as an
// hourglass measures the same time whoever turns it. A new gate turns it over again.
declare name "gatelength";
declare piezo_label "Clessidra";
declare piezo_kind "durata del gate";
declare piezo_jargon "gate delay / gate length";
declare piezo_family "time";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:gate";
declare piezo_outputs "out=Uscita:gate";

import("stdfaust.lib");

delay = hslider("[0]delay[label:Ritardo][unit:s][scale:log]", 0.001, 0.001, 4, 0.001);
length = hslider("[1]length[label:Durata][unit:s][scale:log]", 0.1, 0.001, 4, 0.001);

process(gate) = (elapsed > wait) & (elapsed <= wait + hold)
with {
  rise = (gate > 0.5) > (gate' > 0.5);
  // Read at the rising edge, so a knob or a cable moving meanwhile never cuts the gate short
  // or opens it twice. At least one sample of wait: a new gate over a high output drops it
  // first, so what follows sees a new rising edge.
  wait = ba.sAndH(rise, max(1, rint(delay * ma.SR)));
  hold = ba.sAndH(rise, max(1, rint(length * ma.SR)));
  // Samples since the last rising edge, counted from 1; 0 before the first one. It stops past
  // the longest delay plus length, so a float counter stays exact however long it waits.
  cap = 9 * ma.SR;
  elapsed = (\(e).(select2(rise, select2(e > 0, 0, min(e + 1, cap)), 1))) ~ _;
};
