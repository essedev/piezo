# Lever
scale and shift

With a lever you can move a big weight with little force, or a small one with a lot, and when you push one end down the other goes up. The Lever does this to control signals: it stretches or shrinks them, flips them and moves them up or down.

## How it works

It takes the signal that comes in, multiplies it by Amount and adds Shift. With Amount at 1 and Shift at zero it leaves it as it is; at 0.5 it halves its swing; with negative values it flips it, so an envelope that rises becomes one that falls. With nothing at the input only Shift is left: a steady voltage, handy for tuning or transposing. The usual name is an attenuverter with offset.

## Controls

- **Amount**: how much it multiplies the signal by, from -2 to 2. Below 1 it shrinks it, above it stretches it, below zero it flips it.
- **Shift**: how much it adds, in semitones like the Crystal's Tune. Twelve semitones are one unit of control, an octave of pitch.

## Jacks

- **In** (input): the control signal to measure out, such as a [Breath](env) or a [Die](random).
- **Out**: the signal, scaled and shifted, to send to Pitch on the [Crystal](osc) or Cutoff CV on the [Prism](ladder).

## Try this

- A kick: a Breath with a very short Decay into In, Amount at 2, Out into the Pitch of a Crystal with Tune at its minimum. On every beat the note starts two octaves up and crashes down.
- No cable into In, Shift at -12: the Crystal you send it to drops an octave, below what its own Tune can reach.
- Amount at -1 between a Breath and the Prism: the filter closes on the attack and opens again afterwards.
