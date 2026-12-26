# Seesaw
panner

On a seesaw the weight passes from one side to the other. The Seesaw puts a mono sound at a precise point between the left speaker and the right, and can make it travel from one to the other.

## How it works

It divides the sound between the two outputs: all to the left, all to the right or anywhere in between. The split is not exactly in half: at the center each side gets a little more than half, just enough for the sound to feel equally loud in every position, instead of fading as it crosses the middle. The usual name is an equal-power panner, and the knob is called pan.

## Controls

- **Position**: where the sound sits, from -1 (all left) to 1 (all right). At zero it is in the center.

## Jacks

- **In** (input): the sound to place.
- **Left**: the left side, to the Left input of the [Speaker](output).
- **Right**: the right side.

## Try this

- Two voices, each with its own Seesaw, one at -0.6 and one at 0.6: they separate in space and are easier to follow.
- A cable from a slow [Tide](lfo) to Position: the sound comes and goes between the speakers, like someone pacing in front of you.
- A [Die](random) on Position, driven by the [Pendulum](clock): each note lands in a different spot, like drops of rain.
