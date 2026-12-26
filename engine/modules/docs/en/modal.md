# Bell
modal resonator

Strike a bell and it answers with many notes at once, each fading in its own time. The Bell does not play by itself: it waits for something to strike it, and then it rings.

## How it works

Every object that vibrates has a few favorite frequencies, its modes, and a strike, however dry, sets them all ringing. The Bell has eight modes, tuned above the note at Pitch. With Structure to the left they sit at regular distances, one, two, three times the note, like the harmonics of a string, and the sound is in tune. Move it to the right and they spread into irregular ratios, like those of a real bell, and the sound turns metallic. It is what synth makers call a modal resonator.

What comes into In is the strike: a click, a puff of noise, the sound of another module. A sound that keeps going right on the frequency of a mode would make it grow without end: a limiter keeps it under control, without distortion.

## Controls

- **Tune**: moves the note in semitones.
- **Decay**: how many seconds the lowest mode takes to fade. A few hundredths is a knock on wood, a few seconds a bell, thirty a gong that never ends.
- **Brightness**: how loud the high modes are and how long they last. Low, you hear almost only the note, like muffled wood; high, all the modes ring loud and long, like glass.
- **Structure**: from harmonic (left, a string or a tube) to inharmonic (right, a bell). In between are strange metals and glasses that do not exist in nature.
- **Level**: how loud the sound comes out.

## Jacks

- **In** (input): the strike that makes the Bell ring.
- **Pitch** (input): the note the modes are tuned to, from the [Keyboard](keyboard) or the [Music Box](sequencer).
- **Out**: the ringing.

## Try this

- A [Wind](noise) into a [Valve](vca) opened by a very short [Breath](env), and the Valve into In: a mallet stroke at every gate. With the [Music Box](sequencer) on Pitch it plays like a chime of bells.
- The gate of a [Pendulum](clock) straight into In, Structure fully right and Decay at 6 s: overlapping tolls. Send them to the [Cave](reverb).
- A [Crystal](osc) droning into In, on a different note from the Bell: the modes near its harmonics light up and sing, like piano strings when someone sings close by.
