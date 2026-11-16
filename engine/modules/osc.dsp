// Oscillator: band-limited saw morphing into square, pitch in V/oct (0 = C4).
declare name "osc";
declare piezo_label "Oscillatore";
declare piezo_inputs "pitch=Altezza";
declare piezo_outputs "out=Uscita";

import("stdfaust.lib");

tune = hslider("tune[label:Intonazione][unit:st]", 0, -24, 24, 0.01) : si.smoo;
shape = hslider("shape[label:Forma]", 0, 0, 1, 0.001) : si.smoo;
level = hslider("level[label:Livello]", 0.8, 0, 1, 0.001) : si.smoo;

process(pitch) = (os.saw2ptr(f) * (1 - shape) + os.polyblep_square(f) * shape) * level
with {
  f = 261.6256 * 2 ^ (pitch + tune / 12) : max(1) : min(0.45 * ma.SR);
};
