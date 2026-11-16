// The Prism: four-pole ladder low-pass (TPT), cutoff modulated in octaves by a CV input.
declare name "ladder";
declare piezo_label "Prisma";
declare piezo_kind "filtro passa-basso";
declare piezo_jargon "low-pass filter (VCF, ladder)";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,cutoff_cv=CV taglio:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");

cutoff = hslider("cutoff[label:Taglio][unit:Hz][scale:log]", 1200, 20, 18000, 1) : si.smoo;
resonance = hslider("resonance[label:Risonanza]", 0.3, 0, 1, 0.001) : si.smoo;
cv_amount = hslider("cv_amount[label:Quantità modulazione][unit:oct]", 0, -5, 5, 0.01) : si.smoo;

process(x, cv) = x : ve.lowpassLadder4(resonance * 3.98, fc)
with {
  fc = cutoff * 2 ^ (cv * cv_amount) : max(20) : min(0.45 * ma.SR);
};
