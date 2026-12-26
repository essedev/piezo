// The Mosaic: a bitcrusher that holds the wave in steps, fewer levels and fewer samples a second,
// so the sound breaks into tiles like an old sampler or a game console.
declare name "crusher";
declare piezo_label "Mosaico";
declare piezo_kind "riduttore di bit";
declare piezo_jargon "bitcrusher / sample-rate reducer";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

bits = hslider("[0]bits[label:Bit]", 8, 1, 16, 0.01) : smooth;
// Not smoothed: it only paces the hold, so a jump makes no click, and a smoothed value settles
// a hair short of where it was set: at the host's rate a sample would be held now and then.
rate = hslider("[1]rate[label:Campionamento][unit:Hz][scale:log]", 12000, 100, 48000, 1);
mix = hslider("[2]mix[label:Mix]", 1, 0, 1, 0.001) : smooth;

process(x) = x * (1 - mix) + crushed * mix
with {
  // A phase that gains rate / SR each sample: each time it passes 1 a new sample is taken. At
  // the host's rate or above, every sample is taken and the wave passes as it is.
  step = min(rate / ma.SR, 1);
  phase = (+(step) : \(p).(p - (p >= 1))) ~ _;
  take = (phase' + step >= 1) | (1 - 1');
  // Levels on each side of zero: 1 bit keeps -1, 0 and 1; 16 bits split a unit in 32768.
  levels = 2 ^ (bits - 1);
  crushed = ba.sAndH(take, x) : *(levels) : floor(_ + 0.5) : /(levels);
};
