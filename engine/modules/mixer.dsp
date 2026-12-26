// The River: four channels, each with its level and its place between left and right, flow into
// one stereo pair with a master level. Pan is equal-power, as on the Seesaw.
declare name "mixer";
declare piezo_label "Fiume";
declare piezo_kind "mixer";
declare piezo_jargon "mixer";
declare piezo_family "dynamics";
declare piezo_behavior "passive";
declare piezo_inputs "in1=Canale 1:audio,in2=Canale 2:audio,in3=Canale 3:audio,in4=Canale 4:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";
// Levels on the first row, pans on the second: each column is a channel strip.
declare piezo_mixes_voices "true";
declare piezo_columns "4";

import("stdfaust.lib");
import("piezo.lib");

// The [n] prefixes keep this order on the panel: without them Faust sorts controls by name.
level1 = hslider("[1]level1[label:Livello 1]", 0.8, 0, 1, 0.001) : smooth;
level2 = hslider("[2]level2[label:Livello 2]", 0.8, 0, 1, 0.001) : smooth;
level3 = hslider("[3]level3[label:Livello 3]", 0.8, 0, 1, 0.001) : smooth;
level4 = hslider("[4]level4[label:Livello 4]", 0.8, 0, 1, 0.001) : smooth;
pan1 = hslider("[5]pan1[label:Pan 1]", 0, -1, 1, 0.001) : smooth;
pan2 = hslider("[6]pan2[label:Pan 2]", 0, -1, 1, 0.001) : smooth;
pan3 = hslider("[7]pan3[label:Pan 3]", 0, -1, 1, 0.001) : smooth;
pan4 = hslider("[8]pan4[label:Pan 4]", 0, -1, 1, 0.001) : smooth;
master = hslider("[9]master[label:Master]", 1, 0, 1.5, 0.001) : smooth;

// A channel: its level, then equal-power placement.
strip(level, pan, x) = y * cos(angle), y * sin(angle)
with {
  y = x * level;
  angle = (pan + 1) * ma.PI / 4;
};

process(in1, in2, in3, in4) =
  strip(level1, pan1, in1), strip(level2, pan2, in2), strip(level3, pan3, in3),
  strip(level4, pan4, in4) :> *(master), *(master);
