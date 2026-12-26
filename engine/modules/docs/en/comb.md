# Reed
comb filter

Blow into a reed and the air inside vibrates at a single note, the one that fits its length. The Reed is a tube you can tune: every sound that goes in bounces around inside and comes out pitched, like a plucked string or a bamboo flute.

## How it works

Inside the Reed is a very short delay, exactly as long as one period of the chosen note: at 261 Hz, middle C, a little under 4 thousandths of a second. The sound that leaves the delay goes back to the start and adds to the new one, lap after lap. The frequencies in step with the lap grow stronger and the others cancel out, so the spectrum becomes a comb of peaks on the note and its harmonics, hence the name "comb filter". A dry hit or a puff of noise is enough: the Reed plays its note and lets it die away. Resonance says how much comes back on each lap, and so how long the sound lasts. When it is negative every lap flips the wave: the note drops an octave, only the odd harmonics remain and the sound turns hollow, like a clarinet. Damping takes away a little of the highs on each lap, so the sound darkens as it fades, like a real string. The Reed listens only to what moves at its input: connect a gate and it rings at every edge, without pushing the output off center. If it gets a sound already tuned to its own note with Resonance at maximum, it would swell without end: a soft limit inside holds it back, but it is wise to lower Mix.

## Controls

- **Tune**: the note of the Reed, in semitones above or below middle C, up to three octaves either way.
- **Resonance**: how much sound comes back on each lap. Near 1 the note rings for a long time, at zero it does not ring at all; negative, the note drops an octave and turns hollow.
- **Damping**: how much of the highs the Reed loses on each lap. At zero the note stays bright to the end, high up it darkens quickly, like a nylon string.
- **Mix**: how much ringing against the sound that comes in. At zero only the original passes, at one only the note of the Reed.

## Jacks

- **In** (input): the sound that makes the Reed vibrate: a hit, a gate, some noise, or any sound to color.
- **Pitch** (input): the note, as a voltage (0 is middle C, one unit is an octave), added to Tune.
- **Out**: the sound of the Reed.

## Try this

- The Gate of the [Keyboard](keyboard) into In and its Pitch into Pitch, Resonance at 0.98 and Damping at 0.5: every key plucks a string.
- A [Pendulum](clock) into In and a [Die](random) through a [Staff](quantizer) into Pitch: a harp that plays itself on a scale.
- A chord from the [Crystal](osc) into the Reed, Resonance at -0.9 and Mix at 0.5: the sound takes on a metallic resonance, as if it were playing inside a pipe.
