# Keyboard
live notes

The Keyboard brings what you play into the patch, from your computer keyboard or a MIDI keyboard.

## How it works

When you press a key it sends the note to the Pitch output and opens the Gate for as long as you hold it. With one voice it plays one note at a time: press another while holding the first and the latest wins; let it go and you are back on the previous one. Velocity tells how hard you pressed, if your MIDI keyboard can measure it.

With more voices each note takes one of its own, and the cables leaving the Keyboard carry all the voices together. Every module that receives them runs one copy of itself per voice, and the Speaker adds them up. So a chord comes out of a single oscillator, a single filter and a single envelope on the canvas. A new note takes the free voice that started longest ago, so release tails can finish ringing; if all are busy it steals the one that started first.

## Controls

- **Voices**: how many notes at once, from 1 to 16. Each extra voice costs the engine one more copy of every module that receives it, so in large patches it pays to keep the number low. Changing it starts the voices over from silence.

## Jacks

- **Pitch**: the note you pressed, as a voltage (0 is middle C, one unit is an octave), one per voice.
- **Gate**: open while you hold the key, one per voice.
- **Velocity**: how hard you pressed, from 0 to 1, one per voice.

## Try this

- Set Voices to 4, connect Pitch to a [Crystal](osc) and Gate to a [Breath](env), and play a chord.
- On the computer keyboard A is C, its row plays the white keys and the row above the black ones; Z and X change octave. The rest is in [Playing](suonare).
