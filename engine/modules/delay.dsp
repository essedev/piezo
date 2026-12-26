// The Valley: an echo that comes back again and again, each time softer and darker, as a
// shout across a valley. Turning the time while it repeats bends the echoes like tape.
declare name "delay";
declare piezo_label "Valle";
declare piezo_kind "eco";
declare piezo_jargon "delay";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

time = hslider("[0]time[label:Tempo][unit:s][scale:log]", 0.45, 0.02, 2, 0.001);
feedback = hslider("[1]feedback[label:Ripetizioni]", 0.5, 0, 0.95, 0.001) : smooth;
tone = hslider("[2]tone[label:Tono][unit:Hz][scale:log]", 3000, 300, 12000, 1) : smooth;
mix = hslider("[3]mix[label:Mix]", 0.35, 0, 1, 0.001) : smooth;

// Two seconds at 96 kHz fit in the line.
MAX = 262144;

process(x) = x * (1 - mix) + (x : echoes) * mix
with {
  samples = time : smooth : *(ma.SR) : max(1) : min(MAX - 4);
  // Each repeat goes back in through a gentle low-pass, so the echoes darken as they fade.
  echoes = (+ : de.fdelay(MAX, samples)) ~ (fi.lowpass(1, tone) : *(feedback));
};
