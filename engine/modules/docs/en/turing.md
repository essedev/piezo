# Memory
shift register

A row of sixteen boxes, each on or off, that shifts by one place at every tick: what leaves at one end comes back in at the other. That is how the Memory remembers a small phrase and repeats it, and with the Change knob you decide how much it should forget. Between a melody that repeats exactly and one that never returns lies all the space in between.

## How it works

At every pulse at the Clock jack the boxes move one place. The box that leaves the loop, at the position set by Length, comes back in at the front: so the loop repeats every Length ticks. Before it comes back it can be flipped, from on to off or the other way round, with the probability set by Change. The eight newest boxes, read as a number, become the output value. This is a "Turing machine", after a famous module that takes its own name from Alan Turing. The chance is repeatable: the same Seed always gives the same loop and the same changes.

## Controls

- **Length**: after how many steps the loop repeats, from 2 to 16.
- **Change**: how much the loop forgets. At 0 it is locked and repeats exactly, forever; at 0.5 every step is new, completely random; at 1 every box flips on every lap, so the phrase comes back the same every two laps, twice as long. With small values, such as 0.1, the phrase changes a note now and then.
- **Range**: how wide the output value is, in octaves, from 0 to 4.
- **Start**: center moves the value above and below zero, that is around middle C; zero makes it start there and go up.
- **Seed**: where the loop and its changes start from. Two Memories with different seeds tell different phrases.

## Jacks

- **Clock** (input): every pulse shifts the boxes by one place.
- **Out**: the value of the eight newest boxes, held until the next tick. Through a [Staff](quantizer) it plays notes that are in tune.
- **Gate**: passes the clock pulse when the box that has just come in is on, to send to the Gate of a [Breath](env).

## Try this

- Out to a [Staff](quantizer) on minor pentatonic and then to the Pitch of a [Crystal](osc), with Change at 0.1: a melody that repeats and now and then changes a note. When you like it, take Change to 0 to keep it.
- Gate to the Gate of a [Breath](env) that opens a [Valve](vca): notes play only on the boxes that are on, and the rhythm comes from the same loop as the melody.
- Change at 1 with Length 8: the phrase lasts sixteen ticks, and its second half is the negative of the first.
