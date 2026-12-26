# Arc
function generator

An arc rises, touches its highest point and comes back down. The Arc draws this shape every time it gets a pulse, with a time to rise, one to fall and a curve of your choice. The same module works as an envelope, as a slew limiter and, looped on itself, as a slow oscillator.

## How it works

At every pulse into Trigger the Arc rises from wherever it is to 1 over the Rise time, then comes down over the Fall time. At the end of the fall it gives a short pulse at the End jack. Pulses that arrive while it rises are ignored; one that arrives while it falls sends it back up from there.

If a signal reaches In and no pulse comes, the Arc follows it with its own times, like a [Honey](slew): it goes up at the pace of Rise and down at the pace of Fall. After a pulse, the fall heads back to whatever is at In, zero if there is nothing.

With Loop on, the Arc starts again by itself at every end: it becomes a slow oscillator whose rise and fall you set separately, and End ticks once per cycle. It is what synth makers call a "function generator", like the famous Maths.

## Controls

- **Rise**: how long it takes to rise from 0 to 1, in seconds, from a thousandth to ten.
- **Fall**: how long it takes to fall from 1 to 0, in seconds, from a thousandth to ten.
- **Curve**: the shape of the movement, from -1 to 1. At zero it is a straight line. Toward 1 it is exponential: the rise starts slowly and speeds up, the fall drops quickly and then settles gently, like a string dying away. Toward -1 it is logarithmic: the rise leaps and then slows down, the fall stays high and then drops.
- **Loop**: on, the Arc starts again by itself at the end of every cycle; off, it waits for a pulse.

Every knob can also be moved by a cable plugged straight into it: a [Die](random) on Fall makes every cycle a different length.

## Jacks

- **Trigger** (input): a pulse starts the rise, for example from a [Pendulum](clock) or the gate of a [Music Box](sequencer).
- **In** (input): a control signal to follow with the Rise and Fall times.
- **Out**: the shape, from 0 to 1 for a cycle started by a pulse.
- **End**: a short pulse at the end of every fall.

## Try this

- A Pendulum into Trigger, a very short Rise, Fall at 0.3 and Curve at 0.7, Out to the Valve and to Cutoff CV on a [Prism](ladder): a plucked sound, simpler and quicker to set up than a [Breath](env).
- Loop on, Rise at 2 seconds and Fall at 0.2: a [Tide](lfo) that climbs slowly and collapses, to send to the Pitch of a [Crystal](osc) for a siren that repeats.
- Loop on, End to the Clock of a [Die](random) and the Die's Out into a [Staff](quantizer): a melody whose tempo follows the cycles of the Arc. Move Rise and the melody slows down or speeds up.
