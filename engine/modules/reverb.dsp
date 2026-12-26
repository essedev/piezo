// The Cave: a large, soft reverb (jpverb, after the chorused Lexicon and Alesis units) that
// spreads a voice into a stereo space. Everything sent through it comes out on two sides.
declare name "reverb";
declare piezo_label "Grotta";
declare piezo_kind "riverbero";
declare piezo_jargon "reverb";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";

import("stdfaust.lib");
import("piezo.lib");

decay = hslider("[0]decay[label:Coda][unit:s][scale:log]", 6, 0.5, 30, 0.01) : smooth;
size = hslider("[1]size[label:Ampiezza]", 1.5, 0.5, 3, 0.01);
damp = hslider("[2]damp[label:Smorzamento]", 0.4, 0, 1, 0.001) : smooth;
mix = hslider("[3]mix[label:Mix]", 0.4, 0, 1, 0.001) : smooth;

process(x) = (x, x) : re.jpverb(decay, damp, size, 0.707, 0.3, 0.5, 1, 1, 1, 500, 4000)
  : par(i, 2, *(mix) : +(x * (1 - mix)));
