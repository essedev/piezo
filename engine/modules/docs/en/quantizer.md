# Staff
quantizer

A melody written on a staff can only sit on its lines and in its spaces, never in between. The Staff does this to a control signal: whatever value comes in, the nearest note of the chosen scale comes out.

## How it works

It reads the incoming signal as a pitch, looks for the nearest note of Scale starting from Root, and holds it until the signal gets closer to another one. So a [Die](random) or a [Tide](lfo) wandering freely becomes a melody that is always in tune. Every time the note changes, the Change jack sends a short pulse: connected to the gate of a [Breath](env), each new note plays itself.

## Controls

- **Scale**: the notes allowed. Chromatic keeps them all; major and minor are the classic scales; Dorian, Phrygian, Lydian and Mixolydian are the modes, each with its own color; major pentatonic and minor pentatonic have five notes and never clash; whole tone, made only of whole steps, is suspended and dreamy.
- **Root**: the note the scale starts from, from C to B.

## Jacks

- **In** (input): the signal to put in tune, usually a Die with On notes off, or a Tide.
- **Out**: the note of the scale, to send to the Pitch of the [Crystal](osc).
- **Change**: a pulse at every new note, to send to the gate of the Breath.

## Try this

- A Die with On notes off and Range 1, the Staff on minor pentatonic: a random melody that always sounds good.
- A slow Tide on smooth random into In, and Change to the gate of the Breath: notes appear only when the Tide moves from one to the next, at irregular times.
- The same patch, Scale from Lydian to Phrygian: hear the same melody change its light.
