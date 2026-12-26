# Signals
audio, control and gate, and the colors of the cables

What runs along the cables is numbers that change over time, but they are not all used in the same way. piezo tells three kinds apart, and each cable takes the color of the signal leaving its output. The legend is above the minimap, at the bottom right.

## Audio, yellow

A signal that swings hundreds or thousands of times a second: this is the actual sound, the one that reaches the speakers. It leaves the [Crystal](osc), goes through the [Prism](ladder) and the [Valve](vca), and ends at the [Speaker](output).

## Control, light blue

A value that moves slowly or stands still, and tells another module how to behave: which note to play, how far to open, how much to filter. Control signals include the pitch of the notes, the shape of the [Breath](env), the rolls of the [Die](random), and how hard you press a key. On classic synths they are called CV, for control voltage.

## Gate, pink

A signal that is only on or off, 1 or 0. The Keyboard's gate stays on while you hold a key; the [Pendulum](clock) sends regular pulses, on for half the time and off for the other half. A gate says when something happens: when a note starts, when it ends, when to move one step forward.

## The pitch of notes

Pitch travels as a number: 0 is middle C, each unit more is an octave up, each unit less an octave down. A semitone is a twelfth of a unit. That is why adding two pitches transposes: the [Music Box](sequencer) plays its loop, the Keyboard adds the note you press, and the loop moves up or down.

## Connecting different signals

Inputs say which signal they expect, and the ring of each jack has its color, so you can see where a gate goes before you connect it. But any output can go into any input: an audio wave in a control input moves it so fast that the result becomes a new timbre.
