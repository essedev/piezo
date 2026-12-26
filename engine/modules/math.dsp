// The Abacus: sums, scales and shifts two control signals, and gives their product, the lower
// and the higher. With nothing plugged in it holds a fixed value: the shift alone.
declare name "math";
declare piezo_label "Abaco";
declare piezo_kind "operazioni";
declare piezo_jargon "math / offset / invert / mix";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "a=A:control,b=B:control";
declare piezo_outputs "out=Uscita:control,product=Prodotto:control,minimum=Minimo:control,maximum=Massimo:control";

import("stdfaust.lib");
import("piezo.lib");

scale = hslider("[0]scale[label:Scala]", 1, -2, 2, 0.001) : smooth;
offset = hslider("[1]offset[label:Spostamento]", 0, -5, 5, 0.001) : smooth;

process(a, b) = (a + b) * scale + offset, a * b, min(a, b), max(a, b);
