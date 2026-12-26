// The Seesaw: passes from one signal to another, as a seesaw lowers one side while it raises
// the other. Linear for control signals, constant power for sounds.
declare name "crossfade";
declare piezo_label "Altalena";
declare piezo_kind "dissolvenza";
declare piezo_jargon "crossfader / blend";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "a=A:audio,b=B:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

mix = hslider("[0]mix[label:Miscela]", 0.5, 0, 1, 0.001) : smooth;
curve = hslider("[1]curve[label:Curva][style:menu{'lineare':0;'a potenza costante':1}]", 0, 0, 1, 1);

process(a, b) = a * gain_a + b * gain_b
with {
  // Constant power: the two gains are the sides of a quarter circle, so two unrelated sounds
  // keep their loudness through the middle instead of dipping by 3 dB.
  gain_a = select2(curve, 1 - mix, cos(mix * ma.PI / 2));
  gain_b = select2(curve, mix, sin(mix * ma.PI / 2));
};
