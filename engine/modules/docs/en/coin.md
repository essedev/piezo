# Coin
chance gate

At every pulse that arrives the Coin is tossed: heads the pulse passes, tails it does not. It is the simplest way to make a note play only sometimes, and to turn a fixed rhythm into one that breathes.

## How it works

When a gate opens at In, the Coin decides whether to let it through. Probability says how often: at 0.5 one pulse in two passes, on average, but in no order. The chance is repeatable: the same Seed gives the same tosses at every listen. The usual name is a "Bernoulli gate".

## Controls

- **Probability**: how often a pulse passes, from 0 (never) to 1 (always).
- **Seed**: where the tosses start from. Two Coins with different seeds decide independently.

## Jacks

- **In** (input): the pulses to sift, from a [Pendulum](clock), a [Gear](divider) or the gate of a [Music Box](sequencer).
- **Out**: the pulses that won the toss.

## Try this

- Between the gate of the Music Box and the Breath, with Probability 0.6: the melody skips a few notes, in a different place on every lap.
- Two Coins on the same Pendulum, with different seeds, to two voices: they alternate and meet without ever repeating.
- Into the Clock of a Die, with low Probability: the Die changes value only now and then, and the sound stays still for a long while before it moves.
