# Gear
divider

Two gear wheels of different sizes: while the large one turns once, the small one turns four times. The Gear does this with ticks: it receives many and lets one through every so often, so a fast pulse produces a slower one, always in line with it.

## How it works

It counts the pulses that arrive at the Clock jack and lets the first of each group through: with Ratio 4 one pulse in four passes. The pulse that comes out is as wide as the one that went in. With a Pendulum on sixteenths, Ratio 16 gives one pulse per bar. Ratio stops at 64, so for longer phrases put two Gears in a row.

## Controls

- **Ratio**: one pulse passes every this many, from 1 to 64. At 1 it lets everything through.

## Jacks

- **Clock** (input): the pulses to count, usually from a [Pendulum](clock).
- **Reset** (input): a pulse starts the count again, so the next tick is the first of a new group.
- **Out**: one pulse every Ratio pulses, to send to the [Die](random), to the Reset of a [Tide](lfo) or to the clock of a [Music Box](sequencer).

## Try this

- A Pendulum on sixteenths, Ratio 16, Out to the Clock of the Die and the Die into Cutoff CV on the Prism, with Modulation amount at 2: the filter opens by a new amount on every bar.
- Ratio 32 into the Reset of a slow Tide: its cycle starts again every two bars, always at the same point in the music.
- Out to the Clock of the Music Box: the sequence moves one step per bar, and the melody becomes a slow chord progression.
