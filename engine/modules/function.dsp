// The Arc: at every trigger rises to 1 and falls back, with its own times and curve; with a
// signal in its input it follows it as a slew, and in loop it becomes a slow oscillator.
declare name "function";
declare piezo_label "Arco";
declare piezo_kind "generatore di funzioni";
declare piezo_jargon "function generator (Maths-style)";
declare piezo_family "modulation";
declare piezo_behavior "passive";
declare piezo_inputs "trigger=Trigger:gate,in=Ingresso:control";
declare piezo_outputs "out=Uscita:control,end=Fine:gate";

import("stdfaust.lib");

// Smoothed from zero when the module starts: the floor keeps the first samples finite.
rise = hslider("[0]rise[label:Salita][unit:s][scale:log]", 0.05, 0.001, 10, 0.001) : si.smoo : max(0.001);
fall = hslider("[1]fall[label:Discesa][unit:s][scale:log]", 0.5, 0.001, 10, 0.001) : si.smoo : max(0.001);
curve = hslider("[2]curve[label:Curva]", 0, -1, 1, 0.001) : si.smoo;
loop = hslider("[3]loop[label:Ciclo]", 0, 0, 1, 1);

process(trigger, x) = core ~ (_, _, _, _) : _, !, !, >(0)
with {
  high = trigger > 0.5;
  edge = high > high';

  // The curve bends the speed by level: dy/dt = (a*y + b) / time, with b = a / (e^a - 1), so a
  // full swing from 0 to 1 takes exactly the set time and traces (e^(a*t) - 1) / (e^a - 1):
  // slow at the bottom and fast at the top for a > 0 (exponential), the other way for a < 0
  // (logarithmic), straight at 0. Falling uses the same speeds, so an exponential fall drops
  // fast from the top and settles slowly, as a decay.
  a = curve * 5;
  small(v) = abs(v) < 1e-4;
  b = select2(small(a), a / select2(small(a), exp(a) - 1, 1), 1 - a / 2);
  // (e^v - 1) / v: with it each sample takes the exact step of that equation.
  phi(v) = select2(small(v), (exp(v) - 1) / select2(small(v), v, 1), 1 + v / 2);

  // State: the output, rising (0 or 1), inside a triggered cycle (0 or 1), samples left of the
  // end pulse.
  core(y0, rising0, cycling0, pulse0) = y, rising, cycling, pulse
  with {
    // A trigger starts a cycle, and is ignored while one is rising; in loop the end of a cycle
    // starts the next, and the first one starts by itself.
    start = edge | ((loop > 0.5) & (cycling0 < 0.5));
    rising1 = max(rising0, start);
    cycling1 = max(cycling0, start);
    // Up to 1 while rising; then toward the input, zero when nothing is plugged in.
    target = select2(rising1, x, 1);
    up = target > y0;
    s = select2(up, -1, 1);
    k = 1 / (select2(up, fall, rise) * ma.SR);
    // Outside 0..1, when following the input, the speed is the one at the nearest edge.
    level = min(1, max(0, y0));
    moved = y0 + s * (a * level + b) * k * phi(s * a * k);
    y = select2(up, max(moved, target), min(moved, target));
    rising = rising1 * (y < 1);
    done = cycling1 * (1 - rising) * (y == x);
    cycling = cycling1 * (1 - done);
    // A pulse of 5 ms, shorter on very short cycles so that each one stays distinct.
    width = max(1, int(min(0.005, (rise + fall) / 2) * ma.SR));
    pulse = select2(done, max(pulse0 - 1, 0), width);
  };
};
