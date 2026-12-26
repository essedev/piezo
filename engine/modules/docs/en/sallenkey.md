# Ember
saturated filter

An ember looks dead, but blow on it and it glows red and crackles again. The Ember is a warm, dirty filter: with little resonance it darkens the sound, raise it and it lights up, and near the top it screams on its own.

## How it works

Like the [Prism](ladder) and the [Lens](svf), the Ember lets part of the frequencies through and turns down the rest. The difference is in its character. The sound is pushed into a light saturation, which rounds the tips of the wave and adds harmonics. Then it goes through a filter that sends part of its output back in: that is the resonance. Along that loop sits another saturation, which holds the sound back when the resonance swells, so the Ember can scream without ever blowing up. In the last tenth of the knob the filter oscillates by itself, at a note equal to the cutoff. It is the filter of the Korg MS-20, known as "Sallen-Key" or "Korg 35". As a low-pass it takes away 12 dB per octave; as a high-pass it is gentler, 6 dB per octave, as on the original. The input saturation takes the mean of its curve between one sample and the next, instead of reading it at a single point: harmonics too high for the sample rate are softened before they fold back as out-of-tune frequencies (aliasing). The technique is called antiderivative antialiasing, ADAA. The saturation inside the loop works on a sound that is already filtered, with few highs left to fold.

## Controls

- **Cutoff**: the frequency past which the sound is turned down, in hertz.
- **Resonance**: how much the filter emphasizes the frequencies near the cutoff. From 0.9 up any sound is enough to light it, and then the Ember whistles by itself, even when the input goes back to silence.
- **Drive**: how hard the sound enters the saturation, in decibels. At zero it barely colors it, at the top it fills it with harmonics and squashes it.
- **Mode**: low-pass, which keeps the lows and darkens, or high-pass, which keeps the highs and thins out.
- **Modulation amount**: how many octaves the signal at the Cutoff CV jack moves the cutoff. It starts at zero, where the signal does nothing; when negative, it moves the cutoff the other way.

## Jacks

- **In** (input): the sound to filter.
- **Cutoff CV** (input): a signal that moves the cutoff, in octaves, such as the [Breath](env).
- **Out**: the sound, filtered and warmed up.

## Try this

- A low [Crystal](osc) into the Ember, Resonance at 0.85 and Drive at 18: with a [Breath](env) into Cutoff CV and Modulation amount at 3, each note roars and closes again.
- Resonance at maximum and a single short hit into In, such as a [Drum](drum), to light it: the Ember becomes an oscillator and does not stop. Connect the Pitch of the [Keyboard](keyboard) to Cutoff CV with Modulation amount at 1 and play it.
- High-pass mode, Cutoff at 400 Hz and Resonance at 0.7 on a chord from the [Cave](reverb): the reverb loses the mud in the lows and a metallic halo is left.
