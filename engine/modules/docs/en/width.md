# Fan
stereo widener

A fan closes into a stick or opens into a half circle. The Fan does this to a stereo sound: it narrows it to the center, leaves it as it is or opens it even further to the sides.

## How it works

A stereo sound can be split into two parts: what the two sides have in common, which you hear in the center, and what makes them different, which you hear at the sides. The Fan leaves the common part alone and raises or lowers only the different part. Without it the sound is all in the center, mono; with more of it the sound spreads beyond the speakers. That is why it works on sounds that are already stereo, like the outputs of the [Cave](reverb), the [Flock](chorus), the [Fog](diffuser) or the [Wave](moddelay): a mono sound has nothing to open, and passes as it is. The usual name is a mid/side widener: mid is the center, side the sides.

## Controls

- **Width**: how open the sound is. At zero all in the center, at one as it was, at two wider. What you add to the sides is heard only in stereo: in mono the sides cancel out and the center is left.
- **Balance**: moves the weight between the two sides, by turning down the one you move away from. At the center both sides stay as they are.

## Jacks

- **Left** (input): the left side of the stereo sound, or the only one if Right is free.
- **Right** (input): the right side.
- **Left** (output): the left side, to the Left input of the [Speaker](output).
- **Right** (output): the right side.

## Try this

- After the [Cave](reverb), Width 1.6: the tail opens beyond the speakers and leaves the center free for the voice.
- After the [Flock](chorus), Width at zero: the chorus folds back to mono, and you hear only its swaying, without the space.
- A very slow cable from the [Tide](lfo) to Width: the space breathes, narrowing and widening.
