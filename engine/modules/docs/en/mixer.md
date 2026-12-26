# River
mixer

A river gathers the streams that come down its sides and carries them on together. The River gathers up to four voices, gives each its own volume and its own place between left and right, and carries them to the output as a single stereo pair.

## How it works

Each input has its own column: Level at the top, Pan below, like the channels of a studio mixer. Each voice is turned up or down, then placed between the sides in the same way as the [Seesaw](panner), and at the end all of them are added up on the two outputs. Master sets the whole. Two cables into the same input already add up on their own: the River is for when each voice needs its own volume and its own place. If a channel receives the voices of a polyphonic [Keyboard](keyboard), the River adds them up there, as the Speaker does: after it the sound is a single voice again, and the effects that follow work once instead of once per voice.

## Controls

- **Level 1, 2, 3, 4**: the volume of each channel, from zero (off) to one (full).
- **Pan 1, 2, 3, 4**: where each channel sits, from -1 (all left) to 1 (all right).
- **Master**: the volume of the whole, up to one and a half times. Lower it if the sum of many voices gets too loud.

## Jacks

- **Channel 1, 2, 3, 4**: the voices to mix, one per channel.
- **Left**: the left side of the mix, to the Left input of the [Speaker](output) or to an effect such as the [Cave](reverb) or the [Flock](chorus).
- **Right**: the right side.

## Try this

- Bass, melody, chord and percussion on four channels: the bass in the center, the others spread between the sides, and the Levels to find the balance.
- The River before the [Dam](compressor): the voices are mixed and then held together by a single compressor, as in a studio.
- A cable from a slow [Tide](lfo) to the Level of a channel: that voice comes in and out of the mix on its own.
