// The Mirage: a granular pitch shifter that reads the sound back faster or slower through two
// crossfading windows. Feedback sends the shifted sound around again, for shimmer cascades.
declare name "pitchshift";
declare piezo_label "Miraggio";
declare piezo_kind "trasposizione";
declare piezo_jargon "pitch shifter";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

shift = hslider("[1]shift[label:Trasposizione][unit:st]", 12, -24, 24, 0.01) : smooth;
window = hslider("[2]window[label:Finestra][unit:ms][scale:log]", 60, 10, 200, 0.1) : smooth;
feedback = hslider("[3]feedback[label:Ritorno]", 0, 0, 0.9, 0.001) : smooth;
mix = hslider("[4]mix[label:Mix]", 0.5, 0, 1, 0.001) : smooth;

process(x) = x * (1 - mix) + wet * mix
with {
  // ef.transpose holds 65536 samples: 200 ms at 96 kHz is well inside.
  w = window * ma.SR / 1000;
  // A third of the window crossfades: long enough to hide the seams, short enough to stay clear.
  wet = x : (+ : ef.transpose(w, w / 3, shift)) ~ (*(feedback) : ma.tanh);
};
