// The Pendulum: a clock of regular gate pulses, half the period high.
declare name "clock";
declare piezo_label "Pendolo";
declare piezo_kind "orologio";
declare piezo_jargon "clock";
declare piezo_family "time";
declare piezo_behavior "active";
declare piezo_inputs "";
declare piezo_outputs "tick=Battito:gate";

import("stdfaust.lib");

bpm = hslider("[0]bpm[label:Tempo][unit:bpm]", 110, 30, 300, 1);
division = hslider("[1]division[label:Suddivisione]", 2, 1, 4, 1);

// Starts high on the first sample: the first beat sounds as soon as the patch runs.
process = os.lf_sawpos(bpm / 60 * division) < 0.5;
