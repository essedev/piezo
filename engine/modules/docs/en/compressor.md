# Dam
compressor

A dam lets the river run while it is calm, and holds the water back when the flood comes. The Dam does this with volume: quiet passages go through as they were, loud ones are turned down, and the sound becomes tighter and more even.

## How it works

The Dam keeps listening to how loud the sound is. As long as it stays below Threshold it leaves it alone. When it goes above, it turns it down: with Ratio 4, for every 4 decibels the sound rises past the threshold, only one comes out. The reduction is not instant: it sets in over the Attack time and lets go over the Release time, and much of the character depends on these two. Near the threshold the Dam starts working gently, with no sharp corner. The two sides are always turned down together, going by the louder of the two, so a stereo sound does not lean to one side. With Ratio 20 the Dam becomes a wall: the sound hardly ever goes past the threshold, and it is a limiter. At the end Makeup raises everything, to recover the lost volume.

## Controls

- **Threshold**: the level above which the Dam steps in, in decibels. Zero is the maximum; the lower it is, the more sound gets compressed.
- **Ratio**: how much it turns down what goes past the threshold. At 1 it does nothing, at 2 to 4 it is gentle compression, at 20 a limiter.
- **Attack**: how long it takes to turn down, in thousandths of a second. Long, the first hit of each note gets through intact and stays punchy; short, the hits are squashed too.
- **Release**: how long it takes to let the volume come back, in thousandths of a second. Short, the sound pumps; long, it stays steadier.
- **Makeup**: how much to raise the sound after compression, in decibels.

## Jacks

- **Left** (input): the sound to compress, or the only one if Right is free: then it goes to both sides.
- **Right** (input): the right side, if the sound is already stereo.
- **Left** (output): the left side, to the Left input of the [Speaker](output).
- **Right** (output): the right side.

## Try this

- Notes from the [Music Box](sequencer) opened by a [Breath](env) with a long decay, Threshold -30, Ratio 6 and Attack 20 ms: the hit of each note stays, and the tail comes up and is heard more.
- At the end of the patch, before the [Speaker](output), Threshold -6 and Ratio 20: a limiter that keeps the peaks in check when the [Cave](reverb) and the [Valley](delay) pile up.
- The [River](mixer) with several voices into the Dam, short Release: when the loudest voice comes in the others drop and breathe with it.
