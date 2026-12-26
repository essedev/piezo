# Flock
chorus

A flock flies as one body, but each bird strays a little on its own. The Flock takes one voice and has a small group sing it: all alike, but never perfectly together nor perfectly in tune. The sound gets wider and richer.

## How it works

On each side there are three copies of the sound, each delayed by a few thousandths of a second. The delay of each copy sways slowly back and forth, and as a delay gets shorter or longer the pitch shifts ever so slightly, like a voice that is never exact to the cent. The three copies sway out of step with one another, and those on the right differ again from those on the left: together with the direct sound they make a wide choir, which fills both sides even from a single cable. The usual name is chorus, or ensemble when the voices are many.

## Controls

- **Rate**: how fast the copies sway, in hertz. Slow is a soft choir, fast becomes a tremble.
- **Depth**: how far they sway. At zero the copies stand still and only a light doubling is left; high, the voices drift further out of tune.
- **Delay**: how far behind the copies are, in thousandths of a second. A few thousandths blend the voices, twenty or thirty separate them like a double.
- **Feedback**: how much of each copy goes back into its delay. It adds a metallic color, like a resonating pipe.
- **Mix**: how much chorus against the direct sound. Halfway is the classic chorus, at one only the swaying copies are left.

## Jacks

- **Left** (input): the sound to multiply, or the only one if Right is free: then it goes to both sides.
- **Right** (input): the right side, if the sound is already stereo.
- **Left** (output): the left side of the chorus, to the Left input of the [Speaker](output).
- **Right** (output): the right side.

## Try this

- A sawtooth [Crystal](osc) with a slow chord, Rate 0.3 and Depth 0.6: the classic pad of the eighties, wide from side to side.
- Before the [Cave](reverb), Mix at 0.4: the reverb tail gets broader and more shimmering.
- Rate at 6 Hz, low Depth and Delay at 5 ms: a tight vibrato, like an organ through a rotating speaker.
