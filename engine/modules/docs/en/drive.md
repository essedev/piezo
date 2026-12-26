# Furnace
saturator

In a furnace glass heats up, bends and changes color. The Furnace heats sound: it pushes it past the edge, squashes it and fills it with harmonics, from a light warmth to full distortion.

## How it works

A sound pushed too hard no longer fits: its tips are squashed against a ceiling. Squashing the wave makes it squarer and adds harmonics, and that is what we call saturation or distortion. Curve says how it happens: soft, with the tips rounded as by tape or a tube; hard, with the tips cut clean off, more aggressive; asymmetric, with the two halves of the wave squashed differently, which also adds the even harmonics and sounds warmer and a little dirty. As you raise Drive the volume stays more or less the same and only the character grows. After the saturation, Tone takes away the roughest highs. The new harmonics can be higher than digital sampling can hold, and would come back as out-of-tune frequencies (aliasing). So the Furnace does not squash a single point of the wave: it takes the mean of the curve between one sample and the next, and the harmonics that are too high are softened before they fold back. The technique is called antiderivative antialiasing, ADAA.

## Controls

- **Drive**: how hard the sound enters the saturation, in decibels. A few decibels warm it, above 20 they distort it.
- **Curve**: how the wave is squashed: soft, hard or asymmetric.
- **Tone**: the frequency above which the Furnace takes away highs after the saturation, in hertz. Low, the sound turns dark and round; high, it stays bright and gritty.
- **Mix**: how much saturated sound against what comes in. Halfway, the clean sound stays underneath and the distortion gives it body.
- **Level**: the output volume.

## Jacks

- **In** (input): the sound to heat up.
- **Out**: the saturated sound.

## Try this

- Between the [Crystal](osc) and the [Prism](ladder), Drive at 12 and Curve on soft: the filter gets a denser sound and its resonance sings more.
- After the Prism, Curve on hard and Drive at 30: a scratchy acid bass, to tame with Tone at 2000 Hz.
- Curve on asymmetric and Mix at 0.5 on a pad from the [Cave](reverb): the tail gets a tape-like warmth without losing its clarity.
