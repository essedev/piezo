# Drum
percussion

A drum skin, when struck, falls in pitch as it fades; the wires of a snare sizzle over the hit. The Drum puts these two gestures together and, depending on how you set it, is a kick, a tom, a snare or a hi-hat.

## How it works

Every time the Gate opens, a hit starts. The body is a round wave that begins high and drops in an instant to its note: that fall is what gives a kick its thud. Along with the body you can have a rattle of noise, which dies before the body does, like snare wires. Tone sets the color of both: to the right the body gets rougher and the noise higher. It is the drum voice of a drum machine.

## Controls

- **Tune**: the note of the body in semitones. It starts at -24, the kick; toward zero you get toms and the snare.
- **Decay**: how many seconds the hit takes to fade. A few hundredths for a closed hi-hat, half a second for a kick, a few seconds for a booming tom.
- **Sweep**: how high the body starts before falling to its note. At zero the hit keeps a steady pitch, like a woodblock; at maximum it falls four octaves, a science fiction zap.
- **Noise**: how much noise against the body. At zero only the body, halfway a snare, fully right only the noise.
- **Tone**: the color of the hit. To the left the body is round and the noise dark, like a brush; to the right the body is rough and the noise sizzles, like a cymbal.
- **Level**: how loud the hit comes out.
- **Seed**: where the noise starts from. Two Drums with different seeds each rattle in their own way; the same Seed always repeats the same noise.

## Jacks

- **Gate** (input): every time it opens is a hit. How long it stays open does not matter.
- **Pitch** (input): moves the note of the body, to tune the Drum to a melody or play toms from the [Keyboard](keyboard).
- **Out**: the hit.

## Try this

- A [Pendulum](clock) at 120 bpm with Division 1 into Gate, and the Drum at its starting values: a straight kick, one hit per beat. With a [Gear](divider) in between, Ratio at 2, it plays every other beat.
- For a snare: Tune -5, Decay 0.25 s, Sweep 0.1, Noise 0.6. For a hi-hat: Decay 0.08 s, Noise and Tone at maximum, and a [Coin](coin) before the Gate so some hits are skipped.
- The [Music Box](sequencer) into Pitch and its gate into Gate, Tune -12 and Sweep 0.2: a percussive bass that plays the melody, like those of old drum machines.
