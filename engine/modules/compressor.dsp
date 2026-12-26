// The Dam: a stereo compressor with linked detection, so both sides drop together and the image
// stays put. Above the threshold the level rises by one part in Ratio; at 20 it is a limiter.
declare name "compressor";
declare piezo_label "Diga";
declare piezo_kind "compressore";
declare piezo_jargon "compressor / limiter";
declare piezo_family "dynamics";
declare piezo_behavior "passive";
declare piezo_inputs "in=Sinistra:audio,in_right=Destra:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";
declare piezo_normals "in_right=in";

import("stdfaust.lib");
import("piezo.lib");

threshold = hslider("[1]threshold[label:Soglia][unit:dB]", -18, -60, 0, 0.1) : smooth;
ratio = hslider("[2]ratio[label:Rapporto][scale:log]", 4, 1, 20, 0.01) : smooth;
attack = hslider("[3]attack[label:Attacco][unit:ms][scale:log]", 10, 0.1, 100, 0.01) : smooth;
release = hslider("[4]release[label:Rilascio][unit:ms][scale:log]", 150, 10, 2000, 0.1) : smooth;
makeup = hslider("[5]makeup[label:Guadagno][unit:dB]", 0, 0, 18, 0.1) : smooth;

// A soft knee 6 dB wide around the threshold, so compression sets in gradually.
KNEE = 6;

process(l, r) = l * gain, r * gain
with {
  // Linked: the louder side decides for both.
  level = max(abs(l), abs(r)) : max(1e-6) : log10 : *(20);
  over = level - threshold;
  slope = 1 - 1 / ratio;
  knee = slope * (over + KNEE / 2) ^ 2 / (2 * KNEE);
  reduction = select2(over > KNEE / 2, select2(over > -KNEE / 2, 0, knee), slope * over);
  // The reduction grows at the attack time and falls back at the release time.
  smoothed = reduction : si.onePoleSwitching(attack / 1000, release / 1000);
  gain = ba.db2linear(makeup - smoothed);
};
