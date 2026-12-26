# Rosary
16-step sequencer

A string of sixteen beads to run through your fingers, one at every tick of the Clock. The Rosary is a sequencer like the [Music Box](sequencer), but each step also has an accent, a length and a chance, the probability that it plays: the dynamics of a rhythm with no need for logic gates.

## How it works

At every rising edge of the Clock the Rosary moves to the next step, up to Steps, then starts over. If the step is On and its Chance comes up, it opens the Gate for its Length, a share of the time between two ticks of the Clock: 0.5 is half a step, 1 the whole step minus one sample, so that the next step starts anew. On the first step, when the Rosary does not yet know how long a step lasts, the Gate stays open as long as the Clock does.

Pitch is the Note of the step. Velocity is 1 on steps with an Accent and Unaccented on the others: sent to the Control of a [Valve](vca) or to a knob, it makes the strong hits and the weak ones.

Chance is drawn on every step by a generator with its own Seed, the same in the page and in renders: started again with the same Seed, the Rosary skips the same steps in the same laps. It is drawn on steps that are off too, so changing one step does not move the skips of the others.

## Controls

- **Note 1-16**: the pitch of each step, in semitones from -24 to 24.
- **On 1-16**: whether the step plays.
- **Accent 1-16**: whether the step is strong.
- **Length 1-16**: how long the Gate stays open, from 0.05 to 1 of the step.
- **Chance 1-16**: the probability that the step plays, from 0 (never) to 1 (always).
- **Steps**: how many steps the loop has, from 1 to 16.
- **Unaccented**: the Velocity of the steps without an accent, from 0 to 1.
- **Seed**: changes which steps Chance skips.

Every knob can also be moved by a cable plugged straight into it.

## Jacks

- **Clock** (input): every rising edge moves one step, for example from a [Pendulum](clock).
- **Reset** (input): takes the loop back to the first step.
- **Pitch**: the note of the step.
- **Gate**: open for the length of the step, if it plays.
- **Velocity**: 1 on steps with an accent, Unaccented on the others.

## Try this

- A Pendulum on sixteenths, Gate to a [Drum](drum), Velocity to the Control of a Valve after the Drum: accents on the first and fifth step, Unaccented at 0.4, and you have a hi-hat that breathes.
- Chance at 0.6 on the odd steps: the same rhythm, losing different hits on every lap. Seed decides which: they are the same at every listen, until you change it.
- Short lengths on the even steps and long ones on the odd steps, into a [Breath](env) with high Sustain: a bass that alternates staccato and legato notes.
