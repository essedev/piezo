# Rainbow
spectrum

A prism opens white light into its colors. The Rainbow does this to sound: it opens it into its frequencies, from the lows on the left to the highs on the right, and shows you how strong each one is.

## How it works

Every sound is made of many frequencies together: a note of the [Crystal](osc) has its fundamental and the harmonics above it, the noise of the [Wind](noise) has them all. The Rainbow listens to about the last twentieth of a second, takes it apart with the Fourier transform (FFT for short) and draws 128 bands from 20 Hz to 20 kHz, in decibels: at the top is 0 dB, the level of a full-scale sine. The bands are spread by octaves, like the notes on a keyboard. It changes nothing in the sound, and if it receives several voices it adds them up.

## Controls

- **Smoothing**: how still the bars stay. At zero they follow every instant and jump about; high, they move slowly and show the average character of the sound.

## Jacks

- **In** (input): the sound to look at.

## Try this

- The [Crystal](osc) with Shape at zero: you see the row of harmonics, lower and lower toward the right.
- The Crystal into the [Prism](ladder) and the Prism in here: move Cutoff and you see the harmonics disappear past the frequency you chose.
- The [Wind](noise) going from white to pink to brown: the spectrum leans more and more toward the lows.
