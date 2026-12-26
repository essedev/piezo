// The Lever: scales, inverts and shifts a control signal. With nothing in its input it holds
// a fixed value: the shift alone.
declare name "attenuverter";
declare piezo_label "Leva";
declare piezo_kind "scala e spostamento";
declare piezo_jargon "attenuverter with offset";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:control";
declare piezo_outputs "out=Uscita:control";

import("stdfaust.lib");
import("piezo.lib");

amount = hslider("[0]amount[label:Quantità]", 1, -2, 2, 0.001) : smooth;
// In semitones, as the Crystal's tuning: 12 make one unit of control, an octave of pitch.
shift = hslider("[1]shift[label:Spostamento][unit:st]", 0, -48, 48, 0.01) : smooth;

process(x) = x * amount + shift / 12;
