# Breath
envelope

A real note never stands still: it is born, it grows, it settles and it fades. The Breath draws that shape in time, and whatever listens to it breathes the same way.

## How it works

When the gate opens (a key pressed, a step of the Music Box) the Breath rises to its peak over the attack time, falls to the sustain level over the decay time, and stays there as long as the gate is open. When the gate closes it falls to zero over the release time. The four stages are Attack, Decay, Sustain and Release, hence the technical name ADSR. It makes no sound itself: it is a control signal, to send to whatever should follow that shape.

## Controls

- **Attack**: how long it takes to rise, in seconds. Short is a hit, long is a soft entrance.
- **Decay**: how long it takes to fall from the peak to the sustain level.
- **Sustain**: the level it holds while the note is held, from 0 to 1.
- **Release**: how long it takes to fade once the note is let go.

## Jacks

- **Gate** (input): opens and closes the Breath.
- **Out**: the shape in time, to send to the Valve (volume) or the Prism (timbre).

## Try this

- Long Attack and long Release: the sound becomes a pad that swells and fades away.
- Sustain at zero and a short Decay: each note becomes a dry hit, like a plucked string.
