# Music Box
8-step sequencer

The cylinder of a music box turns and always plays the same melody. The Music Box repeats a loop of eight notes, one step forward at every tick of the Pendulum.

## How it works

It has eight steps in a row. At every pulse at the Clock jack it moves to the next step and sends that step's note to the Pitch output; if the step is on it also opens the gate, for as long as the pulse lasts. After the last step of the length you chose it starts again from the first. Notes are in semitones from middle C: 0 is C, 7 the G above, -12 the C an octave below.

## Controls

- **Note 1** … **Note 8**: the note of each step.
- **On 1** … **On 8**: whether the step plays or stays silent. A step that is off is a rest.
- **Length**: how many steps the loop has, from 1 to 8. With 5 or 7 the loop slips against the beat and makes limping rhythms.

## Jacks

- **Clock** (input): every pulse moves one step forward.
- **Reset** (input): a pulse goes back to the first step.
- **Pitch**: the note of the current step, to send to the Crystal.
- **Gate**: open while a step that is on plays, to send to the Breath.

## Try this

- Connect the Keyboard to the Crystal's Pitch as well: the key you press transposes the whole loop.
- Length at 5 with the Pendulum on sixteenths: a loop that keeps landing on a different part of the beat.
