// The Furnace: a saturator that pushes a sound into a soft, a hard or a lopsided curve, with
// antiderivative anti-aliasing, the level held steady as the drive rises and a tone control after.
declare name "drive";
declare piezo_label "Fornace";
declare piezo_kind "saturatore";
declare piezo_jargon "saturation / distortion";
declare piezo_family "timbre";
declare piezo_behavior "passive";
declare piezo_inputs "in=Ingresso:audio";
declare piezo_outputs "out=Uscita:audio";

import("stdfaust.lib");
import("piezo.lib");

drive = hslider("[0]drive[label:Spinta][unit:dB]", 12, 0, 40, 0.1) : ba.db2linear : smooth;
shape = hslider("[1]shape[label:Curva][style:menu{'morbida':0;'dura':1;'asimmetrica':2}]", 0, 0, 2, 1);
tone = hslider("[2]tone[label:Tono][unit:Hz][scale:log]", 6000, 300, 16000, 1) : smooth;
mix = hslider("[3]mix[label:Mix]", 1, 0, 1, 0.001) : smooth;
level = hslider("[4]level[label:Livello]", 0.8, 0, 1, 0.001) : smooth;

// First-order antiderivative anti-aliasing: the mean of the curve f between this sample and the
// last, (F(u) - F(u')) / (u - u'), and f at the midpoint when the two are too close to divide.
adaa(F, f, u) = select2(near, (F(u) - F(u')) / safe, f((u + u') / 2))
with {
  d = u - u';
  near = abs(d) < 0.01;
  safe = select2(near, d, 1);
};

// Soft: tanh, whose antiderivative log cosh is written so that it never overflows.
logcosh(u) = abs(u) + log(1 + exp(-2 * abs(u))) - log(2);
soft = adaa(logcosh, ma.tanh);
// Hard: a straight line clipped at -1 and 1.
clip(u) = max(-1, min(1, u));
clipF(u) = select2(abs(u) > 1, u * u / 2, abs(u) - 0.5);
hard = adaa(clipF, clip);
// Lopsided: tanh shifted off center, so the two halves of the wave bend differently and the
// sound gains even harmonics; the shift is taken back out so silence stays silence.
B = 0.5;
lop(u) = ma.tanh(u + B) - ma.tanh(B);
lopF(u) = logcosh(u + B) - u * ma.tanh(B);
lopsided = adaa(lopF, lop);

process(x) = ((x + x') / 2 * (1 - mix) + wet * mix) * level
with {
  // Each curve divided by where it takes a full-scale wave, so a louder drive adds edge, not level.
  peak = ma.tanh(drive), 1, (ma.tanh(drive + B) + ma.tanh(drive - B)) / 2 : select3(shape);
  wet = x * drive <: soft, hard, lopsided : select3(shape) : /(peak) : fi.dcblockerat(5)
    : fi.lowpass(2, min(tone, 0.45 * ma.SR));
};
