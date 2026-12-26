# Porthole
oscilloscope

Through a ship's porthole you see the sea moving. The Porthole shows you the shape of a signal while it plays: the wave of an oscillator, the curve of an envelope, the steps of a Die.

## How it works

The Porthole draws the signal that arrives at A, and the one at B over it in another color, for the time of Window. Each drawing starts at the point where A rises through zero: that way a repeating wave stands still on the screen instead of scrolling. If A never goes through zero, such as an envelope that stays above it, the Porthole starts again anyway after two windows. Under each trace is the peak of the signal, the highest value of the last few moments. The usual name is an oscilloscope. It changes nothing in the sound: you can connect it anywhere to look, and if it receives several voices it adds them up.

## Controls

- **Window**: how much time it shows, from 1 millisecond to 2 seconds. A few milliseconds to see the shape of a wave, a few hundred for an envelope or a slow modulation.
- **Zoom**: how much it enlarges in height. Raise Zoom for a weak signal, lower it for one that goes off the screen.

## Jacks

- **A** (input): the main signal, the one that starts the drawing.
- **B** (input): a second signal to compare with the first, for example before and after a filter.

## Try this

- The [Crystal](osc) into A, and move Shape: you see the sawtooth turn into a square wave.
- The [Crystal](osc) into A and the [Prism](ladder) into B, Window at 10 ms: lower Cutoff and you see the corners get rounder.
- The output of the [Breath](env) into A with Window at 1 second: you see the rise, the fall and the release of each note.
