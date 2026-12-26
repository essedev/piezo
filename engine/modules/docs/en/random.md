# Die
random values

At every tick the Die is rolled and keeps its result until the next roll. It brings chance into the patch, but a chance you can repeat: the same seed always gives the same sequence of rolls.

## How it works

When a pulse arrives at the Clock jack it picks a value at random and holds it until the next pulse: a "sample and hold". The value lies between minus and plus Range, in octaves. With On notes on, the value snaps to semitones, so sent to the Crystal it always plays notes that are in tune.

## Controls

- **Range**: how far the rolls can go, in octaves.
- **On notes**: on, values fall on semitones; off, they can sit in between.
- **Seed**: where the sequence starts from. Two Dice with the same seed roll alike; changing it starts a new sequence.

## Jacks

- **Clock** (input): every pulse is a roll.
- **Out**: the result of the last roll.

## Try this

- Send Out to the Crystal's Pitch with On notes on: a melody that makes itself up.
- Send it to Cutoff CV on the Prism, with Modulation amount at 2: the timbre changes at every tick.
