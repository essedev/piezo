// The Ember: the Korg 35 Sallen-Key filter of the MS-20 (zero-delay, after Pirkle), with a drive
// in front and a tanh inside the resonance loop, so it screams near the top but never runs away.
declare name "sallenkey";
declare piezo_label "Brace";
declare piezo_kind "filtro saturo";
declare piezo_jargon "Sallen-Key / MS-20 filter";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio,cutoff_cv=CV taglio:control";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

cutoff = hslider("[0]cutoff[label:Taglio][unit:Hz][scale:log]", 1200, 20, 18000, 1) : smooth;
resonance = hslider("[1]resonance[label:Risonanza]", 0.3, 0, 1, 0.001) : smooth;
drive = hslider("[2]drive[label:Spinta][unit:dB]", 6, 0, 30, 0.1) : ba.db2linear : smooth;
mode = hslider("[3]mode[label:Modo][style:menu{'passa-basso':0;'passa-alto':1}]", 0, 0, 1, 1);
cv_amount = hslider("[4]cv_amount[label:Quantità modulazione][unit:oct]", 0, -5, 5, 0.01) : smooth;

// tanh with first-order antiderivative anti-aliasing: the mean of tanh between this sample and
// the last, (F(u) - F(u')) / (u - u') with F = log cosh, written so that it never overflows.
logcosh(u) = abs(u) + log(1 + exp(-2 * abs(u))) - log(2);
adaa_tanh(u) = select2(near, (logcosh(u) - logcosh(u')) / safe, ma.tanh((u + u') / 2))
with {
  d = u - u';
  near = abs(d) < 0.01;
  safe = select2(near, d, 1);
};

process(x, cv) = x * drive : adaa_tanh
  <: (lowpass ~ (_, _, _) : (!, !, !, _)), (highpass ~ (_, _, _) : (!, !, !, _))
  : select2(mode)
with {
  fc = cutoff * 2 ^ (cv * cv_amount) : max(20) : min(0.45 * ma.SR);
  // Feedback gain: the filter rings as it nears 2 and sings by itself past it, over the last
  // tenth of the knob.
  K = resonance * 2.25;
  g = tan(ma.PI * fc / ma.SR);
  G = g / (1 + g);
  alpha0 = 1 / (1 - K * G + K * G * G);

  // One-pole TPT stage: its state and input in, its low-pass output and next state out.
  lp1(s, v) = G * (v - s) + s, 2 * G * (v - s) + s;

  // Low-pass: LPF1, then the resonant core LPF2 with HPF1 in its feedback. The core's input
  // passes through tanh, which bounds every state.
  lowpass(s1, s2, s3, v) = n1, n2, n3, y2
  with {
    y1 = lp1(s1, v) : _, !;
    n1 = lp1(s1, v) : !, _;
    u = ma.tanh(alpha0 * (y1 + s2 * (K - K * G) / (1 + g) - s3 / (1 + g)));
    y2 = lp1(s2, u) : _, !;
    n2 = lp1(s2, u) : !, _;
    n3 = lp1(s3, K * y2) : !, _;
  };

  // High-pass: HPF1, then the core with HPF2 and LPF1 in its feedback.
  highpass(s1, s2, s3, v) = n1, n2, n3, u
  with {
    y1 = v - (lp1(s1, v) : _, !);
    n1 = lp1(s1, v) : !, _;
    u = ma.tanh(alpha0 * (y1 - s2 * G / (1 + g) + s3 / (1 + g)));
    h2 = K * u - (lp1(s2, K * u) : _, !);
    n2 = lp1(s2, K * u) : !, _;
    n3 = lp1(s3, h2) : !, _;
  };
};
