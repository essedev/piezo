// The Lens: a clean two-pole state variable filter (Cytomic's trapezoidal SVF) that focuses a
// sound four ways at once, low-pass, band-pass, high-pass and notch, its cutoff moved in octaves.
declare name "svf";
declare piezo_label "Lente";
declare piezo_kind "filtro multimodo";
declare piezo_jargon "state variable filter";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,cutoff_cv=CV taglio:control";
declare piezo_outputs "lowpass=Passa-basso:audio,bandpass=Passa-banda:audio,highpass=Passa-alto:audio,notch=Notch:audio";

import("stdfaust.lib");
import("piezo.lib");

cutoff = hslider("[0]cutoff[label:Taglio][unit:Hz][scale:log]", 1000, 20, 20000, 1) : smooth;
resonance = hslider("[1]resonance[label:Risonanza]", 0.2, 0, 1, 0.001) : smooth;
cv_amount = hslider("[2]cv_amount[label:Quantità modulazione][unit:oct]", 0, -5, 5, 0.01) : smooth;

process(x, cv) = x : (step ~ (_, _)) : (!, !, _, _, _, _)
with {
  fc = cutoff * 2 ^ (cv * cv_amount) : max(20) : min(0.45 * ma.SR);
  // Q from 0.5 (no peak) through 0.71 (flat, Butterworth) to 25, evenly to the ear.
  k = 1 / (0.5 * 50 ^ resonance);
  g = tan(ma.PI * fc / ma.SR);
  a1 = 1 / (1 + g * (g + k));
  a2 = g * a1;
  a3 = g * a2;
  // One trapezoidal step (Andrew Simper, Cytomic): the two integrator states in, the next
  // states and the four responses out. Stable for any cutoff below Nyquist and any k > 0.
  step(ic1, ic2, v0) = 2 * v1 - ic1, 2 * v2 - ic2, v2, v1, v0 - k * v1 - v2, v0 - k * v1
  with {
    v3 = v0 - ic2;
    v1 = a1 * ic1 + a2 * v3;
    v2 = ic2 + a2 * ic1 + a3 * v3;
  };
};
