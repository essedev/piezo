# Loom
Euclidean rhythm

On a loom the warp threads are stretched in a row, and the shuttle picks them up at regular intervals to weave the pattern. The Loom does this with ticks: you say how many hits to play in a loop of steps, and it spreads them as evenly as it can. This one rule gives many traditional rhythms, from the Cuban tresillo to bossa nova.

## How it works

Every pulse at the Clock jack moves one step forward. The Loom scatters the Hits over the Steps, leaving almost equal distances between them: 4 hits over 16 steps give a straight four on the floor, 3 over 8 give x..x..x. (the tresillo), 5 over 16 give x..x..x..x..x... . On steps that have a hit the clock pulse passes to Out, as wide as it came in; on the others nothing comes out. It is called a "Euclidean rhythm" because the sum is the same as in Euclid's algorithm for the greatest common divisor.

## Controls

- **Steps**: how many steps the loop has, from 1 to 32.
- **Hits**: how many of those steps play, from 0 to 32. More hits than steps count as every step filled.
- **Rotation**: moves the pattern later, one step at a time, from 0 to 31. The rhythm stays the same but starts at a different point of the loop: 5 over 16 with Rotation 2 becomes ..x..x..x..x..x. .

## Jacks

- **Clock** (input): every pulse is a step, usually from a [Pendulum](clock).
- **Reset** (input): a pulse goes back to the first step. If it arrives together with a clock tick, that tick becomes the first step.
- **Out**: the pulses of the steps that have a hit, to send to the Gate of a [Breath](env) or the Clock of a [Music Box](sequencer).

## Try this

- Two Looms on the same [Pendulum](clock), one with 3 hits over 8 and one with 5 over 16, to two different Breaths and Crystals: a kick and a snare that interlock as in Afro-Cuban percussion.
- Out to the Clock of a [Music Box](sequencer): the melody moves only on the hits, and the same loop of notes changes its gait.
- Connect a slow [Tide](lfo) to Rotation: the pattern slides gently around the loop, and the rhythm shifts its accent without changing the number of hits.
