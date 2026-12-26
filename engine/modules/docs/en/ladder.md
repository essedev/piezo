# Prism
low-pass filter

A prism splits light into its colors. The Prism splits sound into its frequencies and lets only the low ones through. It is the tool that sculpts the timbre of the Crystal.

## How it works

A bright sound is made of many frequencies, from the fundamental up to the high harmonics. The Prism passes everything below the cutoff and turns down what lies above it, more and more the higher it goes: lower the cutoff and the sound darkens, raise it and the sound opens up. Resonance can emphasize the frequencies near the cutoff, until every sound that comes in makes the filter whistle. It is a ladder filter, the same design as in Moog synths: four stages in a row.

## Controls

- **Cutoff**: the frequency above which the sound is turned down, in hertz.
- **Resonance**: how much the filter emphasizes the frequencies near the cutoff. At maximum, every sound that comes in makes the Prism whistle for a moment at the cutoff frequency.
- **Modulation amount**: how many octaves the signal at the Cutoff CV jack moves the cutoff. It starts at zero, where the signal does nothing; when negative, it moves the cutoff the other way.

## Jacks

- **In** (input): the sound to filter, usually from the Crystal.
- **Cutoff CV** (input): a signal that moves the cutoff, such as the Breath, so each note opens and closes.
- **Resonance CV** (input): a signal added to Resonance, from 0 to 1 like the knob; beyond that it stops at the ends.
- **Out**: the filtered sound.

## Try this

- Lower Cutoff to 200 Hz, raise Resonance, then sweep Cutoff by hand: that is the classic synth "wow".
- Patch the Die into Cutoff CV and set Modulation amount to 2: on every tick the filter opens by a different, random amount.
- Low Resonance and a slow Tide into Resonance CV, through a Lever with Amount at 0.4: the filter turns acid, then soft again.
