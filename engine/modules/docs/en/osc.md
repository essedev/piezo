# Crystal
oscillator

Everything starts here. Quartz in a watch vibrates when current reaches it (the piezoelectric effect that gives piezo its name), and the Crystal vibrates too, hundreds of times a second. That vibration is the raw sound everything else is made from.

## How it works

It produces a wave that repeats. The faster it repeats, the higher the note: the A above middle C vibrates 440 times a second. The shape of the wave decides the color of the sound. A sawtooth is full and bright, rich in harmonics; a square wave is hollower, like a clarinet. The note arrives at the input as a voltage: one unit more is an octave higher, as [Signals](segnali) explains.

## Controls

- **Level**: how loud the signal comes out.
- **Shape**: from sawtooth (left) to square wave (right), through every blend in between.
- **Tune**: moves the note in semitones, to tune the Crystal or make it play an octave lower (-12).
- **Drift**: a slow, slight instability of the tuning, like a real crystal reacting to temperature. At zero it is perfectly steady; a little drift makes the sound more alive, a lot makes it waver.

## Jacks

- **Pitch** (input): the note to play, from the Keyboard or the Music Box.
- **Shape CV** (input): a signal added to Shape, such as a [Tide](lfo), so the timbre changes on its own. Past either end it stops at the sawtooth or the square.
- **Out**: the Crystal's wave, to send to the Prism.

## Try this

- Turn Shape while you play and hear the timbre go from bright to hollow.
- Set Shape halfway and patch a slow Tide into Shape CV: the timbre breathes between the two waves without you touching anything.
- Put two Crystals on the same note, one with Tune at 0.1: the slow beating between them makes the sound wide.
