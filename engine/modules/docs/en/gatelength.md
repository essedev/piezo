# Hourglass
gate length

An hourglass always measures the same time, whoever turns it and however they turn it. The Hourglass does this with gates: whatever gate arrives, long or short, it starts a new one that lasts as long as you say, after a wait you choose.

## How it works

When a gate opens at In, the Hourglass waits for Delay and then opens Out for Length, no matter how long the incoming gate stays open. A new gate turns it over again: if Out was open it closes, waits for Delay again and reopens, so whatever follows it hears a new note. The controls are read when the gate arrives. It is a "gate delay" and a "gate length" in one.

## Controls

- **Delay**: the seconds to wait before Out opens, from 1 thousandth to 4 seconds. At minimum Out starts almost at once.
- **Length**: the seconds Out stays open, from 1 thousandth to 4 seconds.

## Jacks

- **In** (input): the gate that turns the hourglass, from a [Pendulum](clock), the gate of a [Music Box](sequencer) or the [Keyboard](keyboard).
- **Out**: the new gate, to send to the Gate of a [Breath](env).

## Try this

- Between the gate of the [Music Box](sequencer) and the [Breath](env), with a short Length: every note becomes staccato, whatever the tempo of the [Pendulum](clock).
- Two Breaths on the same gate, one direct and one after an Hourglass with Delay 0.25: the second voice answers the first like an echo.
- Delay equal to half a beat of the [Pendulum](clock), with a short Length: an offbeat that always falls between one beat and the next.
