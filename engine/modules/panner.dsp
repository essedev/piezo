// The Seesaw: places a mono sound between left and right with an equal-power law, so it keeps
// the same loudness as it moves across.
declare name "panner";
declare piezo_label "Bilico";
declare piezo_kind "panoramica";
declare piezo_jargon "panner";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";

import("stdfaust.lib");
import("piezo.lib");

pan = hslider("[1]pan[label:Posizione]", 0, -1, 1, 0.001) : smooth;

// Cosine and sine of the same angle: the two powers always add up to one.
process(x) = x * cos(angle), x * sin(angle)
with {
  angle = (pan + 1) * ma.PI / 4;
};
