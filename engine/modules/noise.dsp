// The Wind: seeded noise, white, pink or brown, from a bright hiss to a low rumble. The same
// seed blows the same gusts in every host; switching the color cross-fades without a click.
declare name "noise";
declare piezo_label "Vento";
declare piezo_kind "rumore";
declare piezo_jargon "noise generator";
declare piezo_family "sound";
declare piezo_behavior "active";
declare piezo_inputs "";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");

// si.smoo, but starting at the knob's value instead of rising from 0: a hit on the very first
// sample already has its decay, level and color.
smooth = si.smooth((1 - 44.1 / ma.SR) * 1');

color = hslider("[0]color[label:Colore][style:menu{'bianco':0;'rosa':1;'marrone':2}]", 0, 0, 2, 1)
  : smooth;
level = hslider("[1]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;
seed = hslider("[2]seed[label:Seme]", 1, 0, 9999, 1);

// Every color at about the same loudness: 0.25 RMS at full level, peaks near 1.
RMS = 0.25;

process = (white * at(0) + pink * at(1) + brown * at(2)) * level
with {
  // Deterministic, as in the Tide: the same seed blows the same way in every host.
  noise = (+(12345 + 2 * int(seed)) ~ *(1103515245)) / 2147483647.0;
  // Uniform noise in -1..1 has an RMS of 1/sqrt(3).
  white = noise * RMS * sqrt(3);
  // Faust's pink filter, -3 dB per octave; on uniform noise it comes out at 0.0497 RMS
  // (measured).
  pink = noise : no.pink_filter : *(RMS / 0.0497);
  // A leaky integrator, -6 dB per octave above 10 Hz, scaled to the same RMS at every rate.
  pole = exp(-2 * ma.PI * 10 / ma.SR);
  brown = noise * RMS * sqrt(3 * (1 - pole * pole)) : fi.pole(pole);
  // Each color weighs by its distance from the (smoothed) choice.
  at(k) = max(0, 1 - abs(color - k));
};
