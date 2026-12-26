# Honey
slew limiter

A spoon moving through honey cannot jerk: however hard you push, it glides. The Honey does this to control signals: a sudden jump becomes a glide, with one time to go up and one to come down.

## How it works

The signal that comes in tries to reach its new value at once; the Honey lets it move only as fast as you say. When the signal rises, Rise counts; when it falls, Fall counts, so you can have a slow rise and a quick fall, or the opposite. On a melody this is portamento: the notes do not jump, they slide into each other. The technical names are "slew limiter" and "lag".

With Shape on linear it moves at a constant speed: a jump of one unit (an octave of pitch, or an envelope from 0 to 1) takes the time you set, a jump of two units takes twice as long. With Shape on exponential it starts fast and slows down as it arrives, like a string settling: any jump, large or small, is almost complete (99%) in the time you set.

## Controls

- **Rise**: how long it takes to go up, in seconds, from a thousandth to ten.
- **Fall**: how long it takes to come down, in seconds, from a thousandth to ten.
- **Shape**: linear, at a constant speed; exponential, fast at first and slow at the end, with the same time for every jump.

Every knob can also be moved by a cable plugged straight into it.

## Jacks

- **In** (input): the signal to slow down, such as the Pitch of a [Keyboard](keyboard), a [Die](random) or a [Music Box](sequencer).
- **Out**: the same signal, without the jumps.

## Try this

- Between the Music Box's Pitch and the [Crystal](osc), Rise and Fall at 0.08 seconds with Shape on exponential: the melody slides from note to note like a voice or a violin.
- A Die rolled on every tick of a [Pendulum](clock), into the Honey with long Rise and Fall, then into Cutoff CV on a [Prism](ladder): instead of random steps, a filter that wanders slowly and never repeats.
- The gate of a Music Box into In, Rise at 0.3 and Fall at 0.01, Out to the Valve: a gate becomes a simple envelope that comes in gently and closes at once. Swap the two times for a sound that starts sharp and fades.
