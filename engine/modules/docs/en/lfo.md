# Tide
slow oscillator

The tide rises and falls so slowly that you never see it move, but an hour later the beach is a different place. The Tide does this inside a patch: a wave too slow to be a sound, which gently moves the filter, the timbre or the pitch and makes the sound change over time.

## How it works

It is an oscillator like the Crystal, only very slow: instead of vibrating hundreds of times a second it takes a few seconds per cycle, even more than a minute. You do not listen to it, you connect it: Out is a control signal that goes from -1 to 1, to send wherever something should move by itself. The usual name is LFO, low-frequency oscillator.

Shape picks how it rises and falls. From left to right: sine, soft and regular; triangle, which goes up and down in straight lines; sawtooth, which rises slowly and drops all at once; square, which jumps between two values; smooth random, which picks a new point on every cycle and glides to it. In between, neighboring shapes blend.

## Controls

- **Rate**: how many cycles a second, in hertz. 0.5 is one cycle every two seconds, 0.05 one every twenty. At 126 bpm eight bars last about 15 seconds, which is 0.066 Hz.
- **Shape**: from sine to smooth random, by way of triangle, sawtooth and square.
- **Depth**: how large the wave is. At 1 it goes from -1 to 1; lower down the movement shrinks around zero.
- **Seed**: where the smooth random starts from. Two Tides with the same seed wander alike; with different seeds each goes its own way.

## Jacks

- **Reset** (input): a pulse restarts the cycle from the beginning. Connected to a [Gear](divider) it keeps the Tide in time with the music.
- **Out**: the slow wave, to send to Cutoff CV on the [Prism](ladder), to Shape CV on the [Crystal](osc) or, through a [Lever](attenuverter), to Pitch.

## Try this

- Rate 0.07 and Out into the Prism's Cutoff CV, with Modulation amount at 2: the filter opens and closes in about eight bars.
- Shape fully right, Rate 0.3 and Out into the Crystal's Shape CV: the timbre keeps changing and never repeats.
- Rate 5 and Out into a Lever with Amount 0.02, then to Pitch: a light vibrato.
