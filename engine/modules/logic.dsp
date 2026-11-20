// The Crossroads: combines two gates as paths that split and join. AND opens when both are
// open, OR when either is, XOR when only one is, and NOT A turns the first upside down.
declare name "logic";
declare piezo_label "Bivio";
declare piezo_kind "porte logiche";
declare piezo_jargon "logic (AND, OR, XOR, NOT)";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "a=A:gate,b=B:gate";
declare piezo_outputs "and=AND:gate,or=OR:gate,xor=XOR:gate,not=Non A:gate";

import("stdfaust.lib");

process(a, b) = ha & hb, ha | hb, ha xor hb, 1 - ha
with {
  ha = a > 0.5;
  hb = b > 0.5;
};
