# Mosaic
bitcrusher

A mosaic rebuilds a picture out of square tiles: from far away you recognize it, up close you see the steps. The Mosaic does it with sound: it rebuilds it out of a few steps, like the samplers and game consoles of the eighties.

## How it works

Digital sound is a row of numbers, one per sample, tens of thousands a second. The Mosaic impoverishes it in two ways. Bits says how many different values each number can have: with 16 bits there are tens of thousands and you hear no difference; with 8 a grainy hiss is left; with 2 or 3 the wave becomes a staircase of a few steps, harsh and noisy. Sample rate says how many times a second the Mosaic takes a new number: between one and the next it holds the last. Lower it and the sound fills with reflected frequencies that were not there, metallic and out of tune. It is the same aliasing the other modules try to avoid: here it is exactly the sound you are after. With Bits and Sample rate at maximum the sound passes almost untouched.

## Controls

- **Bits**: how many levels the wave can have, from 1 to 16. Values in between work too, so you can go down smoothly.
- **Sample rate**: how many times a second the Mosaic takes a new value, in hertz. Below 4000 Hz the sound crumbles.
- **Mix**: how much of the tiled sound against what comes in. At zero only the original passes, at one only the reduced sound.

## Jacks

- **In** (input): the sound to reduce.
- **Out**: the sound in steps.

## Try this

- A [Crystal](osc) into the Mosaic with Bits at 4 and Sample rate at 8000 Hz: the sound of a handheld console.
- A slow [Tide](lfo) on Sample rate: the sound goes from clean to crumbled and back, like a radio losing its signal.
- After the [Cave](reverb), Bits at 6 and Mix at 0.4: the reverb tail turns grainy, like an old sampler.
