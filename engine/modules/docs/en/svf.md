# Lens
multimode filter

A lens brings one part of the picture into focus and blurs the rest. The Lens does it with sound: it picks a zone of frequencies and brings it forward, in four different ways and all at once, one per output.

## How it works

A sound is made of many frequencies, from the fundamental up to the high harmonics. The Lens divides them around the cutoff and gives four readings of the same sound: Low-pass keeps what lies below the cutoff, High-pass what lies above, Band-pass only a band around it, Notch everything except that band. Past the cutoff the sound drops by 12 dB per octave: an octave above the cutoff it is down to about a quarter of its volume, two octaves above to a sixteenth. It is gentler than the [Prism](ladder), which takes away twice as much, and it stays clean: it does not distort even when you push it. This is a state variable filter, in Andrew Simper's digital version, stable at any cutoff.

## Controls

- **Cutoff**: the frequency around which the Lens divides the sound, in hertz.
- **Resonance**: how much the Lens emphasizes the frequencies near the cutoff. At zero there is no peak; near the maximum the filter whistles, and a sound right on the cutoff comes out much louder: turn the volume down before going up. In the Notch, instead, raising it narrows the hole.
- **Modulation amount**: how many octaves the signal at the Cutoff CV jack moves the cutoff. It starts at zero, where the signal does nothing; when negative, it moves the cutoff the other way.

## Jacks

- **In** (input): the sound to filter.
- **Cutoff CV** (input): a signal that moves the cutoff, in octaves, such as the [Breath](env) or the [Tide](lfo).
- **Low-pass**: the sound without the highs above the cutoff, darker.
- **Band-pass**: only the band around the cutoff, thin and nasal.
- **High-pass**: the sound without the lows below the cutoff, lighter.
- **Notch**: the whole sound minus the band around the cutoff, as if someone had punched a hole in it.

## Try this

- A [Crystal](osc) into the Lens, Band-pass to the [Speaker](output) and a slow [Tide](lfo) into Cutoff CV with Modulation amount at 2: the band slides up and down and the sound seems to talk.
- Low-pass to the left of the Speaker and High-pass to the right: the same sound opens in two, the body on one side and the sparkle on the other.
- Resonance at zero, where the hole is widest, and Notch to the Speaker: with a [Breath](env) into Cutoff CV and Modulation amount at 3 the hole runs through the sound on every note, like a phaser.
