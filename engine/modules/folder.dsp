// The Origami: a sine wavefolder that folds a wave back on itself the harder it is pushed, with
// an offset for uneven folds and antiderivative anti-aliasing, so the new harmonics stay clean.
declare name "folder";
declare piezo_label "Origami";
declare piezo_kind "wavefolder";
declare piezo_jargon "wavefolder";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

fold = hslider("[0]fold[label:Pieghe][scale:log]", 2.5, 1, 12, 0.01) : smooth;
symmetry = hslider("[1]symmetry[label:Simmetria]", 0, -1, 1, 0.001) : smooth;
mix = hslider("[2]mix[label:Mix]", 1, 0, 1, 0.001) : smooth;
level = hslider("[3]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;

// The folder is sin(pi/2 u): a straight line near zero, then every unit past 1 folds back.
// With first-order ADAA it outputs the mean of the fold between this sample and the last,
// (F(u) - F(u')) / (u - u') with F = -2/pi cos(pi/2 u), here in the exact product form
// sin(pi/2 m) sinc(pi/4 d), with m the midpoint and d the step: no cancellation, no division by 0.
folded(u) = sin(ma.PI / 2 * m) * sinc(ma.PI / 4 * d)
with {
  m = (u + u') / 2;
  d = u - u';
  sinc(z) = select2(abs(z) < 1e-4, sin(z) / select2(abs(z) < 1e-4, z, 1), 1);
};

// The dry path is averaged over the same two samples, so the two line up when mixed.
process(x) = ((x + x') / 2 * (1 - mix) + wet * mix) * level
with {
  // The offset bends the folds and adds a constant: the blocker takes the constant away.
  wet = x * fold + symmetry : folded : fi.dcblockerat(5);
};
