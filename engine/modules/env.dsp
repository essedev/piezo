// The Breath: ADSR envelope, triggered while the gate input is above 0.5.
declare name "env";
declare piezo_label "Respiro";
declare piezo_kind "inviluppo";
declare piezo_jargon "envelope (ADSR)";
declare piezo_family "dynamics";
declare piezo_behavior "passive";
declare piezo_columns "4";
declare piezo_inputs "gate=Gate:gate";
declare piezo_outputs "out=Uscita:control";

import("stdfaust.lib");

attack = hslider("attack[label:Attacco][unit:s][scale:log]", 0.005, 0.001, 5, 0.001);
decay = hslider("decay[label:Decadimento][unit:s][scale:log]", 0.2, 0.001, 5, 0.001);
sustain = hslider("sustain[label:Sostegno]", 0.6, 0, 1, 0.001);
release = hslider("release[label:Rilascio][unit:s][scale:log]", 0.3, 0.001, 10, 0.001);

process(gate) = en.adsr(attack, decay, sustain, release, gate > 0.5);
