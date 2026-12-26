// The Valve: voltage-controlled amplifier, the signal times a non-negative control.
declare name "vca";
declare piezo_label "Valvola";
declare piezo_kind "amplificatore";
declare piezo_jargon "VCA";
declare piezo_family "dynamics";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,cv=Controllo:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

gain = hslider("[0]gain[label:Guadagno]", 1, 0, 2, 0.001) : smooth;

process(x, cv) = x * max(0, cv) * gain;
