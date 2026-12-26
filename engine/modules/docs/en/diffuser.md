# Fog
diffuser

In fog you can still see shapes, but their edges dissolve. The Fog does this to sound: a dry hit becomes a small cloud, soft and close, that fades almost at once instead of leaving a long tail like a reverb.

## How it works

The sound passes through a row of stages, up to eight per side. Each stage delays it by a few thousandths of a second and mixes it with itself, without changing its color or its volume: it only moves its parts in time, some a little earlier and some a little later. A sharp attack, which was all in one instant, scatters into a handful of very dense reflections. The delays of the stages are never multiples of one another, and they differ between left and right: the reflections do not line up, and the two sides sound a little different even when a single sound goes in. The usual name is a diffuser, a chain of all-pass filters, the same building block found inside reverbs.

## Controls

- **Size**: how long the delays are. Low, the cloud is tight and a little metallic; high, the hit spreads out over a tenth of a second and more.
- **Diffusion**: how much each stage scrambles the sound. At zero the stages only delay it and the attack stays sharp; toward the maximum the attack dissolves completely.
- **Stages**: how many stages to use, from 1 to 8. Each one more makes the cloud denser and a little longer; changing it while it plays does not click.
- **Motion**: how much the delays slowly sway over time. It takes away the pipe-like sound a still cloud can have, and makes it come alive.
- **Mix**: how much fog against the direct sound. At zero only the sound as it is passes, at one only the cloud.

## Jacks

- **Left** (input): the sound to dissolve, or the only one if Right is free: then it goes to both sides.
- **Right** (input): the right side, if the sound is already stereo.
- **Left** (output): the left side, to the Left input of the [Speaker](output) or of another stereo module.
- **Right** (output): the right side.

## Try this

- Before the [Cave](reverb): the Fog softens the attacks and the Cave's tail starts out already full, without separate first reflections.
- Short notes from a [Crystal](osc) opened by a fast [Breath](env), Stages at 8, Diffusion at maximum and Mix at 1: each note becomes a puff, like the stroke of a brush.
- After the [Valley](delay), with low Size: the echoes lose their edge and melt into one another.
