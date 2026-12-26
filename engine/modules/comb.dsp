// The Reed: a comb filter tuned to a pitch, a short delay fed back on itself through a gentle
// damping filter, so that a click or a burst of noise rings like a tube or a plucked string.
declare name "comb";
declare piezo_label "Canna";
declare piezo_kind "filtro a pettine";
declare piezo_jargon "comb filter / resonator";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,pitch=Altezza:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

tune = hslider("[0]tune[label:Intonazione][unit:st]", 0, -36, 36, 0.01) : smooth;
feedback = hslider("[1]feedback[label:Risonanza]", 0.9, -0.99, 0.99, 0.001) : smooth;
damp = hslider("[2]damp[label:Smorzamento]", 0.3, 0, 1, 0.001) : smooth;
mix = hslider("[3]mix[label:Mix]", 0.5, 0, 1, 0.001) : smooth;

// A period of 20 Hz at 192 kHz fits in the line.
MAX = 16384;

process(x, pitch) = x * (1 - mix) + ring * mix
with {
  f = 261.6256 * 2 ^ (pitch + tune / 12) : max(20) : min(ma.SR / 4);
  // The loop is one period long: the line, plus one sample of the feedback and one of the
  // damping filter, which delays every frequency alike, so the tuning holds at every damping.
  line = ma.SR / f - 2 : max(1) : min(MAX - 5);
  // Symmetric three-tap damping: unity at low frequencies, 1 - 4c at the top. Never above 1,
  // so the loop stays stable at any feedback below 1.
  c = damp / 4;
  damping(v) = c * v + (1 - 2 * c) * v' + c * v'';
  // A positive feedback piles up a constant, and the slow swell of a step, many times over:
  // that swell would fill the limit below and choke the ring. So the line only takes what
  // moves faster than 40 Hz, and a gate plugged in rings cleanly at its edges.
  moving = x : fi.highpass(2, 40);
  // A tone held right on the tuned pitch would pile up a hundredfold too: a soft limit in the
  // loop, transparent below 1 (2% at 1), holds it under 4.
  limit(v) = 4 * ma.tanh(v / 4);
  // The resonance alone, without the sound that excites it.
  ring = moving : (+ ~ (de.fdelay3(MAX, line) : damping : limit : *(feedback))) : -(moving);
};
