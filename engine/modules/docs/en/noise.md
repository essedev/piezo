# Wind
noise

The Wind does not play a note: it blows. It is the hiss of the sea, of wind in the trees, of a radio between two stations. On its own it has no pitch, but feed it to other modules and it becomes the raw material of percussion, gusts and breaths.

## How it works

It produces a signal that changes at random on every sample and never repeats: a noise generator. Color decides how the energy is spread between lows and highs, and borrows its names from the colors of light. White noise has the same energy at every frequency and sounds like a bright hiss, full of highs. Pink loses a little energy with each octave up (3 decibels) and sounds more balanced to the ear, like a waterfall. Brown loses twice as much, and is a dark rumble, like the sea far away. All three colors come out at the same average volume.

The randomness is repeatable: the same Seed always blows the same way, at every listen and on every computer.

## Controls

- **Color**: white, pink or brown, from the brightest to the darkest. Change it while it plays and one color fades into the other without clicks.
- **Level**: how loud the noise comes out.
- **Seed**: where the randomness starts from. Two Winds with different seeds blow independently, and sent to Left and Right of the [Speaker](output) they make a wide sound.

## Jacks

- **Out**: the noise, to send to a filter such as the [Prism](ladder) or to a [Valve](vca).

## Try this

- White Wind into the [Prism](ladder) with high Resonance, and a slow [Tide](lfo) on the Cutoff knob: the whistle of wind rising and falling.
- Wind through a [Valve](vca) opened by a very short [Breath](env) (minimum Attack, Decay 0.05 s, Sustain at zero), with the gate from a [Pendulum](clock): an electronic hi-hat.
- Brown Wind into the [Cave](reverb) with high Mix: a distant sea that never stops, to put under a melody.
