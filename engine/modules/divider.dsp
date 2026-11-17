// The Gear: lets one clock pulse through every N, as a small gear turns once while a large one
// turns N times. A gate on reset makes the next pulse the first of a new round.
declare name "divider";
declare piezo_label "Ingranaggio";
declare piezo_kind "divisore di clock";
declare piezo_jargon "clock divider";
declare piezo_family "time";
declare piezo_behavior "passive";
declare piezo_inputs "clock=Clock:gate,reset=Reset:gate";
declare piezo_outputs "out=Uscita:gate";

import("stdfaust.lib");

ratio = hslider("ratio[label:Rapporto]", 4, 1, 64, 1);

process(clock, reset) = high * first
with {
  high = clock > 0.5;
  rise = high > high';
  restart = (reset > 0.5) > (reset' > 0.5);
  // Rising edges of the clock since the start or the last reset: the pulse keeps its count
  // for as long as it stays high, so the output is as wide as the input pulse. A reset that
  // lands while the clock is high counts that pulse as the first, so a reset and a clock from
  // two sources a sample apart still start the round together.
  count = (+(rise) : select2(restart, _, high)) ~ _;
  first = (count > 0) & (int(count - 1) % int(ratio) == 0);
};
