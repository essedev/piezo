# Abacus
math

On an abacus you move beads to add, subtract and multiply. The Abacus does sums with control signals: it adds them, scales them, shifts them, multiplies them, and tells which of the two is lower and which is higher. Many small utilities in one module.

## How it works

It takes the two signals that arrive at A and B and gives four results at once. Out is their sum multiplied by Scale, plus Offset. Product is A times B: if either is zero the product is zero, so B works as a tap for A. Minimum and Maximum give the lower and the higher of the two, moment by moment. A jack with no cable counts as zero.

So the same module does many jobs. With no cables it is a steady voltage, Offset, handy for tuning or for holding a knob at a precise value. With Scale at -1 it flips the signal (an "inverter"). With Scale at 0.5 and two signals it gives their average, a blend of the two.

## Controls

- **Scale**: how much it multiplies the sum of A and B by, from -2 to 2. Below zero it flips it.
- **Offset**: how much it adds at the end, from -5 to 5 units. One unit is an octave of pitch.

Every knob can also be moved by a cable plugged straight into it.

## Jacks

- **A** (input): the first signal, such as a [Tide](lfo) or a [Breath](env).
- **B** (input): the second signal.
- **Out**: (A + B) times Scale, plus Offset.
- **Product**: A times B.
- **Minimum**: the lower of A and B.
- **Maximum**: the higher of A and B.

## Try this

- The Keyboard into A, a slow, small Tide into B, Out into the Pitch of the [Crystal](osc): the note you play, with vibrato on top. Offset at 1 takes it up an octave.
- A Breath into A and a Tide into B, Product into Cutoff CV on a [Prism](ladder): the filter trembles only while the note breathes, and stops when the Breath closes.
- Two [Dice](random) with different seeds into A and B, Maximum into a [Staff](quantizer) and on to the Crystal: a melody that prefers high notes, because it always keeps the higher of two rolls.
