// The Threshold: a gate that opens while a signal is above a level and closes below it. A
// little hysteresis keeps a noisy signal from making it chatter around the level.
declare name "comparator";
declare piezo_label "Soglia";
declare piezo_kind "comparatore";
declare piezo_jargon "comparator / Schmitt trigger";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:control";
declare piezo_outputs "gate=Gate:gate,inverse=Inverso:gate";

import("stdfaust.lib");

// Levels act at once: a threshold that glided would open the gate late.
threshold = hslider("[0]threshold[label:Livello]", 0, -5, 5, 0.001);
hysteresis = hslider("[1]hysteresis[label:Isteresi]", 0.05, 0, 2, 0.001);

process(x) = above, 1 - above
with {
  // Opens above the level plus half the hysteresis, closes below it minus half: in between the
  // gate stays as it was.
  open = threshold + hysteresis / 2;
  close = threshold - hysteresis / 2;
  above = (\(was).(select2(was, x > open, x >= close))) ~ _;
};
