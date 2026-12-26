// The Fan: splits a stereo sound into what the two sides share (mid) and what sets them apart
// (side), then scales the side part: from mono, through the original image, to wider.
declare name "width";
declare piezo_label "Ventaglio";
declare piezo_kind "allargatore stereo";
declare piezo_jargon "stereo width (mid/side)";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Sinistra:audio,in_right=Destra:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";
declare piezo_normals "in_right=in";

import("stdfaust.lib");
import("piezo.lib");

width = hslider("[1]width[label:Larghezza]", 1, 0, 2, 0.001) : smooth;
balance = hslider("[2]balance[label:Bilanciamento]", 0, -1, 1, 0.001) : smooth;

// Balance only turns down the side it moves away from: at the center both stay as they are.
process(l, r) = (mid + side) * min(1, 1 - balance), (mid - side) * min(1, 1 + balance)
with {
  mid = (l + r) / 2;
  side = (l - r) / 2 * width;
};
