# Mirage
pitch shifter

In the desert a mirage shows something that is really there, only moved. The Mirage plays the incoming sound moved higher or lower, without changing how long it lasts: the same melody, an octave above or a fifth below.

## How it works

The Mirage keeps recording the sound into a small memory and reads it back faster, to go up, or slower, to go down. Reading faster would run out of memory, so the reading jumps back at regular intervals, the Window, and two staggered readings take turns, fading into each other so the jump is not heard. Hence its slightly grainy character, which you hear more on large intervals. With Feedback, the shifted sound goes back in and is shifted again: an octave up becomes two, then three, a ladder of reflections that climbs and fades. The usual name is a pitch shifter, and its cascade with a reverb is called shimmer.

## Controls

- **Shift**: how far to move the pitch, in semitones, up to two octaves up or down. 12 is an octave, 7 a fifth.
- **Window**: how often the reading jumps, in thousandths of a second. Short, the sound stays precise but buzzes a little; long, it is smoother but you hear small echoes.
- **Feedback**: how much of the shifted sound goes back in to be shifted again. High, every note multiplies into a ladder of reflections.
- **Mix**: how much shifted sound against the direct one. Halfway you hear two voices an interval apart; at one only the shifted one.

## Jacks

- **In** (input): the sound to shift.
- **Out**: the direct sound together with the shifted one.

## Try this

- Shift 12, Feedback 0.6, and then the [Cave](reverb) with a long Decay: shimmer, a reverb that climbs like a choir of angels.
- Shift -12 and Mix 0.5 under a melody from the [Music Box](sequencer): the same line doubled an octave down, like a bass following it.
- Shift 7 and a short Window on brief notes: a chord of a fifth from a single note, a little metallic.
