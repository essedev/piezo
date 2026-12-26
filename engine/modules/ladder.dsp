// The Prism: four-pole ladder low-pass (TPT), cutoff modulated in octaves by a CV input and
// resonance by another, added to the knob.
declare name "ladder";
declare piezo_label "Prisma";
declare piezo_kind "filtro passa-basso";
declare piezo_jargon "low-pass filter (VCF, ladder)";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,cutoff_cv=CV taglio:control,resonance_cv=CV risonanza:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

cutoff = hslider("[0]cutoff[label:Taglio][unit:Hz][scale:log]", 1200, 20, 18000, 1) : smooth;
resonance = hslider("[1]resonance[label:Risonanza]", 0.3, 0, 1, 0.001) : smooth;
cv_amount = hslider("[2]cv_amount[label:Quantità modulazione][unit:oct]", 0, -5, 5, 0.01) : smooth;

process(x, cv, resonance_cv) = x : ve.lowpassLadder4(res * 3.98, fc)
with {
  res = resonance + resonance_cv : max(0) : min(1);
  fc = cutoff * 2 ^ (cv * cv_amount) : max(20) : min(0.45 * ma.SR);
};
