// The Bell: eight tuned resonators that ring when something strikes them, from a string's
// harmonic overtones to the inharmonic ones of a bell. A limiter keeps a sustained input tame.
declare name "modal";
declare piezo_label "Campana";
declare piezo_kind "risonatore modale";
declare piezo_jargon "modal resonator";
declare piezo_family "sound";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,pitch=Altezza:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");

// si.smoo, but starting at the knob's value instead of rising from 0: a hit on the very first
// sample already has its decay, level and color.
smooth = si.smooth((1 - 44.1 / ma.SR) * 1');

tune = hslider("[0]tune[label:Intonazione][unit:st]", 0, -24, 24, 0.01) : smooth;
decay = hslider("[1]decay[label:Durata][unit:s][scale:log]", 2, 0.05, 30, 0.01) : smooth;
brightness = hslider("[2]brightness[label:Brillantezza]", 0.5, 0, 1, 0.001) : smooth;
structure = hslider("[3]structure[label:Struttura]", 0.5, 0, 1, 0.001) : smooth;
level = hslider("[4]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;

MODES = 8;
// Overtones of a bell, after Risset's: his partials over the lowest one.
bell(k) = ba.take(k + 1, (1, 1.643, 2.125, 3.036, 3.571, 4.893, 5.357, 6.714));
// A single click of 1 rings at about 0.8 with all the modes in phase.
CLICK = 0.4;
CEILING = 0.9;

process(x, pitch) = x <: par(k, MODES, mode(k)) :> limit : *(level)
with {
  f = 261.6256 * 2 ^ (pitch + tune / 12);
  // From whole-number ratios (a string) to the bell's, through stretched ones in between.
  ratio(k) = (k + 1) ^ (1 - structure) * bell(k) ^ structure;
  // Dark: the upper modes are quieter and fade sooner. Bright: all equal, all as long.
  weight(k) = ratio(k) ^ (-2 * (1 - brightness));
  total = sum(k, MODES, weight(k));

  // A TPT state-variable band-pass, stable at any frequency and damping. Divided by g, its
  // response to a click has the same height at every frequency.
  mode(k) = *(CLICK * weight(k) / total * fade / g) : fi.svf.bp(fk, q)
  with {
    wanted = f * ratio(k);
    fk = wanted : max(10) : min(0.45 * ma.SR);
    // A mode fades out as it nears the top of the band, instead of folding back.
    fade = (0.45 * ma.SR - wanted) / (0.05 * ma.SR) : max(0) : min(1);
    g = tan(ma.PI * fk / ma.SR);
    t60 = decay * ratio(k) ^ (brightness - 1);
    q = ma.PI * fk * t60 / 6.908 : max(0.5);
  };

  // A peak limiter: instant attack, 0.3 s release. A click passes untouched; a sound held
  // on a resonance, which would grow by thousands, stays under the ceiling without clipping.
  release = exp(-1 / (0.3 * ma.SR));
  limit(y) = y * CEILING / max(envelope, CEILING)
  with {
    envelope = abs(y) : max ~ *(release);
  };
};
