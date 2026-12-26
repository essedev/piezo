# Origami
wavefolder

A sheet of paper folded back on itself becomes a crane. The Origami does this to the wave of a sound: when it rises too far, instead of cutting it off it folds it back, and every fold adds new harmonics. It is the timbre of "west coast" synthesis, glassy and shifting.

## How it works

While the wave stays small it passes almost as it is. When it goes past the edge, the part in excess turns back, like a sheet hitting a wall; push it further and it folds again on the other side, and so on. Folds says how hard the wave is pushed against the edge: more folds, more high harmonics, and the sound goes from soft to metallic to vocal. Move Folds while it plays and the timbre changes continuously, like a filter opening but with a color all its own. Folding creates very high harmonics, which digital sampling cannot hold and folds back into out-of-tune frequencies (aliasing). To limit that, the Origami does not fold a single point of the wave: it takes the mean of the fold between one sample and the next, and the harmonics that are too high are softened before they fold back. The technique is called antiderivative antialiasing, ADAA. The price is that the very highest frequencies soften slightly.

## Controls

- **Folds**: how hard the wave is pushed against the edge. At 1 it is barely rounded, toward 12 it folds many times.
- **Symmetry**: shifts the wave to one side before folding it, so the two halves fold differently and the sound gets more nasal and rough. At zero the folds are the same above and below.
- **Mix**: how much folded sound against what comes in. At zero only the original passes, at one only the folded sound.
- **Level**: the output volume.

## Jacks

- **In** (input): the sound to fold. Smooth waves, like those from the low-pass of a [Lens](svf), give the most beautiful folds.
- **Out**: the folded sound.

## Try this

- A [Crystal](osc) into the [Lens](svf) with a low cutoff, Low-pass into the Origami: the almost smooth wave folds into the sound of a glass bell.
- A slow [Tide](lfo) on Folds: the timbre breathes from soft to cutting without any filter.
- The [Breath](env) on Folds and a [Valve](vca) after it: each note starts full of harmonics and mellows as it fades, like a plucked string.
