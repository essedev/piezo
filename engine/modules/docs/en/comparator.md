# Threshold
comparator

A door with a raised threshold: only those who lift their foot high enough get through. The Threshold watches a control signal and opens a gate when it goes above a level, then closes it when it comes back below. It turns a curve into a yes or a no.

## How it works

It compares the signal at In with Level. Above it, Gate is open; below it, closed. Inverse does the opposite: open when Gate is closed. The usual name is comparator.

A signal that crosses Level slowly, with a little trembling, would go back and forth across it many times, and the Gate would chatter. Hysteresis prevents that: it is a band around Level. To open, the signal must rise above Level plus half of Hysteresis; to close, it must fall below Level minus half. Inside the band the Gate stays as it was. This behavior is called a "Schmitt trigger".

## Controls

- **Level**: the value to go above, from -5 to 5. A zero splits a [Tide](lfo) into two equal halves.
- **Hysteresis**: how wide the band around Level is, from 0 to 2. At zero the Gate flips as soon as the signal crosses Level; the wider it is, the more the signal has to make up its mind before the Gate changes.

Every knob can also be moved by a cable plugged straight into it.

## Jacks

- **In** (input): the signal to compare, such as a Tide, a [Breath](env) or a [Die](random).
- **Gate**: open while the signal is above Level.
- **Inverse**: open while the signal is below, the opposite of Gate.

## Try this

- A slow Tide into In, Gate to a [Breath](env): a long note every time the Tide rises above zero. Raise Level and the notes get shorter.
- A Tide with a random shape into In, Level at 0.5: gates that arrive with no fixed timing, to send to the Clock of a [Die](random) for a melody that changes when it feels like it.
- Gate and Inverse to two Breaths, each with its own voice: when one plays the other is silent, and they take turns following the Tide.
