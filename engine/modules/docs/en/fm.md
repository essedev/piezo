# Orbit
FM oscillator

A moon circling a planet makes it wobble slightly. In the Orbit two oscillators do the same: the second circles the first and pushes it back and forth, and out of that push come bells, brass and electric basses.

## How it works

Inside are two sine waves, the simplest and purest there are. The first, the carrier, plays the note you hear. The second, the modulator, is not heard directly: it vibrates at a multiple of the carrier's frequency, set by Ratio, and pushes the carrier's wave a little ahead and a little behind as it turns. That push creates new harmonics around the note: with a low Index the sound stays sweet, with a high one it turns rich and cutting. This is two-operator FM synthesis, the family of the Yamaha DX7, the synth behind the electric pianos and basses of the eighties.

## Controls

- **Tune**: moves the note in semitones.
- **Ratio**: how many times faster the modulator turns, from a quarter to sixteen. Whole numbers (1, 2, 3...) give tuned sounds, like real instruments: the knob likes to settle on them, and on quarters and halves below 1. In between the sound turns metallic, like a bell.
- **Index**: how hard the modulator pushes. At zero you hear a pure sine; around 2 or 3 the sound opens up like brass; near 10 it is harsh and packed with harmonics.
- **Feedback**: the modulator also pushes itself, and its wave goes from round to sawtooth. It adds harmonics and, near the top, some roughness.
- **Level**: how loud the sound comes out.

## Jacks

- **Pitch** (input): the note to play, from the [Keyboard](keyboard) or the [Music Box](sequencer).
- **FM** (input): an extra push from outside, from another oscillator. The stronger the signal, the further the carrier is pushed, even with Index at zero.
- **Out**: the sound of the Orbit.

## Try this

- Ratio 1, Index from 0 to 5 while you play: the sound goes from a flute to brass. A [Breath](env) on the Index knob starts each note bright and mellows it as it rings, like real brass.
- Ratio 3.5 and Index 4, with a short [Breath](env) into a [Valve](vca): bells and glass. Put the [Valley](delay) after it.
- A [Crystal](osc) playing a fixed note into the FM input, and the [Keyboard](keyboard) on Pitch: each note you play meets the Crystal in a different way, sometimes sweet, sometimes jarring.
