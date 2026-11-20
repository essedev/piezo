// The Coin: tossed at every gate, it lets the gate through only when it lands right. The
// probability sets how often; the seed makes the tosses the same at every play.
declare name "coin";
declare piezo_label "Moneta";
declare piezo_kind "porta casuale";
declare piezo_jargon "probability gate (Bernoulli gate)";
declare piezo_family "chance";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:gate";
declare piezo_outputs "out=Uscita:gate";

import("stdfaust.lib");

probability = hslider("[0]probability[label:Probabilità]", 0.5, 0, 1, 0.001);
seed = hslider("[1]seed[label:Seme]", 1, 0, 9999, 1);

process(gate) = high * kept
with {
  high = gate > 0.5;
  toss = high > high';
  // Deterministic, as in the Tide: the same seed tosses the same way in every host.
  noise = (+(12345 + 2 * int(seed)) ~ *(1103515245)) / 2147483647.0;
  kept = ba.sAndH(toss, (noise + 1) / 2 < probability);
};
