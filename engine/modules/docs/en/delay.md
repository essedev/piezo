# Valley
echo

Shout into a valley and your voice comes back, then again, each time softer and farther away. The Valley brings the sound back after a time you choose, and brings it back again until it dies out.

## How it works

It keeps the sound in memory and sends it out after the Time you set. Part of what comes out goes back in, so the echo repeats: on every lap it passes through a filter that takes away a little of the highs, and the repeats get darker as they recede, like those of old tape echoes. If you turn Time while the repeats are playing, their pitch bends for a moment, like tape slowing down. The usual name is a delay.

## Controls

- **Time**: how long before the echo returns, in seconds. A few hundredths double the sound, half a second is a real echo, two seconds a distant answer.
- **Feedback**: how much of the echo goes back in. At zero it returns only once, near the maximum it goes on for a long time.
- **Tone**: how bright the repeats stay, in hertz. Low, the echo darkens quickly.
- **Mix**: how much echo against the direct sound.

## Jacks

- **In** (input): the sound to bring back.
- **Out**: the direct sound together with its echoes, to send to the [Cave](reverb) or the [Speaker](output).

## Try this

- Set Time to three eighth notes of the Pendulum (at 120 bpm, 0.75 s): the echoes fall off the beat and weave the melody with itself.
- Feedback at 0.85 and Tone at 1500 Hz: the notes stretch into a dark trail that lasts for seconds.
- Turn Time while it plays, to hear the tape bend. Then let a slow [Tide](lfo) do it: a cable can also end on a knob, and with a small depth the echo sways slightly, like worn tape.
