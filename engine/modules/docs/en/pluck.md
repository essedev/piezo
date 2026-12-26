# String
plucked string

Pluck a guitar string: it vibrates hard, then slowly calms down to silence. The String does just that, with a new stroke of the pick at every gate it receives.

## How it works

When the Gate opens, the String throws a short burst of noise, as long as a single vibration, into a loop that sends it round and round. On every lap the burst repeats, and by repeating it becomes a note: the more laps a second, the higher the note. On every lap a filter takes away a little of the highs, as air does with a real string, so the sound starts bright and mellows as it fades. This is the Karplus-Strong algorithm, named after the two researchers who published it in 1983.

The loop is tuned to within a hundredth of a semitone: the String plays in tune with the [Crystal](osc) and the other voices.

## Controls

- **Tune**: moves the note in semitones, to tune the String or make it play an octave lower (-12).
- **Decay**: how many seconds the note takes to fade. A few tenths is a dry pizzicato, like a muted double bass; thirty seconds is a harp string that refuses to stop.
- **Brightness**: how clear the stroke is and how long the highs last. Low, a soft touch of the fingertip; high, a metal pick on a tight string.
- **Position**: where the string is plucked. Near the bridge (left) the sound is thin and nasal; at the middle of the string (right) it is round and hollow, because the even harmonics are missing, as in a clarinet.
- **Level**: how loud the note comes out.
- **Seed**: where the burst of noise starts from. Each pluck is a little different from the last, as with a real hand; the same Seed repeats the same series of plucks.

## Jacks

- **Pitch** (input): the note to play, from the [Keyboard](keyboard) or the [Music Box](sequencer).
- **Gate** (input): every time it opens is a pluck. How long it stays open does not matter: the note fades according to Decay.
- **Out**: the vibration of the string.

## Try this

- The [Music Box](sequencer) into Pitch and its gate into Gate, Decay at 1 s: a harp that plays itself. Add the [Cave](reverb) for a large hall.
- Decay at 0.2 s, low Brightness and Tune at -24: a plucked bass, dry and deep.
- Two Strings on the same note, one with Tune at 0.1, and a [Coin](coin) before the Gate of one of them: a mandolin that sometimes doubles the stroke.
