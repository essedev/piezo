// The Snapshot: takes a picture of a control signal at every clock and holds it until the next,
// or follows it while the gate is high and freezes it when the gate falls.
declare name "samplehold";
declare piezo_label "Scatto";
declare piezo_kind "campiona e tieni";
declare piezo_jargon "sample and hold / track and hold";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:control,clock=Clock:gate";
declare piezo_outputs "out=Uscita:control";

import("stdfaust.lib");

mode = hslider("[0]mode[label:Modo][style:menu{'campiona':0;'segui':1}]", 0, 0, 1, 1);

process(x, clock) = select2(mode, sample, track)
with {
  high = clock > 0.5;
  rise = high > high';
  // Sample: the value at the rising edge, kept until the next one.
  sample = ba.sAndH(rise, x);
  // Track: the input itself while the gate is high, the last of it while the gate is low.
  track = ba.sAndH(high, x);
};
