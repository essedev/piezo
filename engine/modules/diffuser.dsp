// The Fog: a chain of up to eight all-pass stages per side that smears transients into a soft
// cloud without a long tail. Delays are mutually prime and differ between the two sides.
declare name "diffuser";
declare piezo_label "Nebbia";
declare piezo_kind "diffusore";
declare piezo_jargon "diffuser (all-pass chain)";
declare piezo_family "space";
declare piezo_behavior "passive";
declare piezo_inputs "in=Sinistra:audio,in_right=Destra:audio";
declare piezo_outputs "left=Sinistra:audio,right=Destra:audio";
declare piezo_normals "in_right=in";

import("stdfaust.lib");
import("piezo.lib");

size = hslider("[1]size[label:Ampiezza]", 1, 0.1, 2, 0.001) : smooth;
diffusion = hslider("[2]diffusion[label:Diffusione]", 0.6, 0, 0.8, 0.001) : smooth;
stages = hslider("[3]stages[label:Stadi]", 6, 1, 8, 1);
motion = hslider("[4]motion[label:Movimento]", 0.3, 0, 1, 0.001) : smooth;
mix = hslider("[5]mix[label:Mix]", 0.8, 0, 1, 0.001) : smooth;

// The longest stage at size 2 and 96 kHz is about 3400 samples.
MAX = 4096;
STAGES = 8;

// Base delays in samples at 48 kHz, all prime, so the echoes of the stages never line up.
left_base(i) = ba.take(i + 1, (113, 167, 241, 337, 431, 547, 677, 811));
right_base(i) = ba.take(i + 1, (127, 179, 251, 349, 443, 563, 691, 827));

// A slow sine per stage, each at its own rate, so the delays drift apart instead of together.
wobble(rate) = sin(2 * ma.PI * phase)
with {
  phase = (+(rate / ma.SR) : ma.frac) ~ _;
};

// One stage, faded in or out as the Stages knob passes it, so turning it never clicks. Motion
// swings each delay by up to 0.4% of itself: enough to keep the cloud from ringing metallic.
stage(base, i, offset) = _ <: *(1 - on), (fi.allpass_fcomb(MAX, n, diffusion) : *(on)) :> _
with {
  on = (i < stages) : smooth;
  swing = motion * 0.004 * base(i) * wobble(0.11 + 0.07 * i + offset);
  n = (base(i) * size + swing) * ma.SR / 48000 : max(1) : min(MAX - 2);
};

side(base, offset, x) = x * (1 - mix) + (x : seq(i, STAGES, stage(base, i, offset))) * mix;

process(l, r) = side(left_base, 0, l), side(right_base, 0.031, r);
