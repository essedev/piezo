# Swing
crossfader

A swing goes from one end to the other and passes through the middle on the way. The Swing does this between two signals: as it leaves one it nears the other, and halfway you hear them both. It works for sounds as well as for control signals.

## How it works

It takes two signals, A and B, and mixes them according to Blend: at 0 only A comes out, at 1 only B, halfway a bit of both. The usual name is crossfader.

Curve says how they share the stage. Linear: halfway, each is at half volume. It is the right choice for control signals, because in the middle it gives exactly the average of the two. With two different sounds, though, the volume dips a little halfway. With equal power the two stay louder in the middle, so the overall volume is the same all the way across: it is the right choice for going from one sound to another.

## Controls

- **Blend**: where the swing is, from 0 (only A) to 1 (only B).
- **Curve**: linear, for control signals; equal power, for sounds.

Every knob can also be moved by a cable plugged straight into it: a [Tide](lfo) on Blend rocks the Swing by itself.

## Jacks

- **A** (input): the first signal, heard with Blend at 0.
- **B** (input): the second signal, heard with Blend at 1.
- **Out**: the blend of the two.

## Try this

- Two [Crystals](osc) with different shapes into A and B, Curve on equal power, a slow Tide on Blend: the timbre goes back and forth between the two, with no dips in volume.
- The dry sound into A and the same thing through a [Cave](reverb) into B: Blend becomes the amount of reverb, to turn while you play.
- Two [Dice](random) into A and B, Curve on linear, Blend moved by a [Breath](env): at the start of each note the first Die is in charge, at the end the second.
