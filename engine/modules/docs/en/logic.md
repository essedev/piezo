# Crossing
logic gates

At a crossing two roads meet and part again. The Crossing makes two gates meet and gets four out of them: when both are open, when at least one is, when only one is, and the opposite of the first. Out of two simple rhythms you build a new one.

## How it works

It watches the gates that arrive at A and B, moment by moment, and opens each output according to a rule. These rules come from digital electronics, and their names are also those of the jacks:

- AND: open when A and B are open together.
- OR: open when at least one of the two is open.
- XOR ("one or the other"): open when only one is open, closed when both are open or both are closed.
- Not A: open when A is closed, and the other way round.

An input with no cable is always closed. The Crossing has no knobs: it only does the logic.

## Jacks

- **A** (input): the first gate, for example from a [Pendulum](clock).
- **B** (input): the second gate, for example from a [Gear](divider) or a [Coin](coin).
- **AND**: open when A and B are open together.
- **OR**: open when at least one of the two is open.
- **XOR**: open when only one of the two is open.
- **Not A**: open when A is closed.

## Try this

- A Pendulum into two Gears, one with Ratio 3 into A and one with Ratio 4 into B, OR to a [Breath](env): a limping rhythm that repeats every twelve ticks. XOR gives the same rhythm without the hit where the two coincide, AND only that hit.
- Two Coins on the same Pendulum, with different seeds, into A and B: AND plays rarely, OR often, XOR in between. Three densities from the same chance, for three voices.
- The gate of a [Music Box](sequencer) into A and Not A to the Clock of a [Die](random): the Die changes value only in the rests between notes, and the timbre of the next note is ready in advance.
