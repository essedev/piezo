// The Orbit: two-operator FM. A modulator circles the carrier at a ratio of its pitch and
// bends its phase; the index sets how far, feedback makes the modulator bend itself.
declare name "fm";
declare piezo_label "Orbita";
declare piezo_kind "oscillatore FM";
declare piezo_jargon "2-operator FM";
declare piezo_family "sound";
declare piezo_behavior "active";
declare piezo_inputs "pitch=Altezza:control,fm=FM:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");

// si.smoo, but starting at the knob's value instead of rising from 0: a hit on the very first
// sample already has its decay, level and color.
smooth = si.smooth((1 - 44.1 / ma.SR) * 1');

tune = hslider("[0]tune[label:Intonazione][unit:st]", 0, -24, 24, 0.01) : smooth;
ratio = hslider("[1]ratio[label:Rapporto][scale:log]", 1, 0.25, 16, 0.001) : snap : smooth;
index = hslider("[2]index[label:Indice]", 2, 0, 10, 0.001) : smooth;
feedback = hslider("[3]feedback[label:Retroazione]", 0, 0, 1, 0.001) : smooth;
level = hslider("[4]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;

// The knob is sticky around whole ratios (and quarters below 1): near one it barely moves
// off it, halfway between two it passes through, so the curve stays continuous.
snap(r) = q + step * 4 * d * d * d
with {
  step = select2(r < 1, 1, 0.25);
  q = floor(r / step + 0.5) * step;
  d = (r - q) / step;
};

// Feedback up to 1.5 radians turns the modulator's sine into a near sawtooth.
FEEDBACK = 1.5;

process(pitch, fm) = sin(2 * ma.PI * carrier_phase + index * modulator + ma.PI * fm) * level
with {
  f = 261.6256 * 2 ^ (pitch + tune / 12) : min(0.45 * ma.SR);
  // Phases from 0 to 1, wrapped at every sample: as precise after an hour as at the start.
  phase(freq) = (+(freq / ma.SR) : ma.frac) ~ _;
  carrier_phase = phase(f);
  modulator_phase = phase(f * ratio : min(0.49 * ma.SR));
  // The modulator feeds back the mean of its last two samples, which keeps it from hunting.
  modulator = (mean : *(FEEDBACK * feedback) : +(2 * ma.PI * modulator_phase) : sin) ~ _
  with {
    mean(y) = (y + y') / 2;
  };
};
