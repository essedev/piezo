# Hail
burst

A hailstone never falls alone: what hits the roof is a flurry of quick knocks. The Hail turns a single pulse into a burst of pulses close together, which can also speed up or slow down, like a ball bouncing lower and lower.

## How it works

When a gate opens at the Trigger jack the burst starts: as many pulses as Count, one every Spacing seconds. Each pulse stays on for part of the spacing, as Width says. Acceleration shortens or stretches the gaps along the burst. The controls are read when the trigger arrives and hold for the whole burst; a new trigger cuts off the one in progress and starts another. The usual names are "burst" and "ratchet": on drum machines it is the repeated hit that makes a hi-hat roll.

## Controls

- **Count**: how many pulses the burst has, from 1 to 16.
- **Spacing**: the seconds between the start of one pulse and the next, from 5 thousandths to 1 second. Short, the hits merge into a buzz; long, they become a rhythm.
- **Width**: how long each pulse stays on, as a share of the spacing: 0.5 means on for half the time.
- **Acceleration**: from -1 to 1. At 0 the hits are regular; at 1 the burst speeds up, and the last gap is a quarter of the first; at -1 it slows down, and the last is four times the first.

## Jacks

- **Trigger** (input): every gate that opens starts a burst, from a [Pendulum](clock), a [Gear](divider) or a [Coin](coin).
- **Out**: the pulses of the burst, to send to the Gate of a [Breath](env).

## Try this

- Between a [Coin](coin) and the [Breath](env) of a short sound, with Count 3 and Spacing 0.06: now and then the note repeats in a little roll, like the ratchet of a drum machine.
- Acceleration at 1, Count 12 and Spacing 0.2: a ball bouncing to a stop.
- Out to the Clock of a [Music Box](sequencer): at every trigger the melody runs ahead a few steps, then waits.
