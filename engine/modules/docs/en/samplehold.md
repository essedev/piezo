# Snapshot
sample and hold

A camera does not follow movement: each shot freezes an instant and keeps it until you shoot again. The Snapshot does this to a control signal: on every clock tick it takes its value and holds it still, so a flowing curve becomes a staircase.

## How it works

It watches the signal at In and the gate at the Clock jack. In sample mode, on every tick (the instant the gate opens) it reads the value at In and holds it at Out until the next tick, whatever the signal does meanwhile. In track mode, instead, Out copies In while the gate stays open and freezes on the last value when the gate closes. The first is a "sample and hold", the second a "track and hold". Before the first tick Out is at zero.

## Controls

- **Mode**: sample holds the value read when the gate opens; track follows the signal while the gate is open and freezes it when it closes.

Like every knob, Mode can also be moved by a cable plugged straight into it.

## Jacks

- **In** (input): the signal to photograph, such as a [Tide](lfo) or the output of a [Breath](env).
- **Clock** (input): the gate that decides when to shoot, from a [Pendulum](clock), a [Gear](divider) or a [Coin](coin).
- **Out**: the held value, in steps.

## Try this

- A slow Tide into In, a Pendulum into Clock, Out into a [Staff](quantizer) and then to the Pitch of a [Crystal](osc): the curve becomes a melody that climbs and descends in steps, always in time and always in tune.
- A fast Tide, much faster than the Pendulum: the values look random, but they repeat a long pattern that comes back. Change the Tide's Rate a little and the pattern changes completely.
- Track mode, with the gate of a [Music Box](sequencer) into Clock and a Tide into In, sent to Cutoff CV on a [Prism](ladder): the filter moves while the note plays and stays still in the rests.
