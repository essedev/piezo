// The Crystal: band-limited saw morphing into square, pitch in V/oct (0 = C4), with a slow
// drift of the tuning like a real crystal that feels its temperature. A CV adds to the shape.
declare name "osc";
declare piezo_label "Cristallo";
declare piezo_kind "oscillatore";
declare piezo_jargon "oscillator (VCO)";
declare piezo_family "sound";
declare piezo_behavior "active";
declare piezo_inputs "pitch=Altezza:control,shape_cv=CV forma:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

tune = hslider("[0]tune[label:Intonazione][unit:st]", 0, -24, 24, 0.01) : smooth;
shape = hslider("[1]shape[label:Forma]", 0, 0, 1, 0.001) : smooth;
level = hslider("[2]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;
drift = hslider("[3]drift[label:Deriva]", 0.15, 0, 1, 0.001) : smooth;

// Up to 40 cents of slow wander at full drift; deterministic noise, same in every host.
wander = drift * 0.033 * no.lfnoise(0.4);

process(pitch, shape_cv) = (os.saw2ptr(f) * (1 - mix) + os.polyblep_square(f) * mix) * level
with {
  mix = shape + shape_cv : max(0) : min(1);
  f = 261.6256 * 2 ^ (pitch + tune / 12 + wander) : max(1) : min(0.45 * ma.SR);
};
