# Playing
the computer keyboard, the octaves and MIDI

Notes enter the patch through the [Keyboard](keyboard), the module that brings in what you play. Without a Keyboard in the patch the keys do nothing: add one from the catalog and connect its **Pitch** and **Gate**.

## The computer keyboard

The keys are laid out like those of a piano, on two rows:

- The middle row plays the white keys: A is C, then S, D, F, G, H, J, K for D, E, F, G, A, B and the C above. L and the key after it reach the D and E above.
- The row above plays the black keys: W, E between C, D and E, then T, Y, U between F, G, A and B, and O and P in the octave above.
- Z goes down an octave, X up. At the start A is middle C (C4), and you can go down or up three octaves.

Keys count by their position, not by the letter printed on them: on a US keyboard the key after L is the semicolon. From the computer keyboard every note has the same force; **Velocity** changes only with a MIDI keyboard.

## One note at a time, or several together

When you add it, the Keyboard is monophonic: it plays one note at a time. Press another while holding the first and the latest wins; let it go and you are back on the previous one. To play chords, raise its **Voices** knob, up to 16.

## MIDI keyboards

A MIDI keyboard connected to the computer plays right away, even if you plug it in while the page is open. MIDI is the language electronic instruments have used to exchange notes since the eighties. piezo is made for Chrome, where the browser supports it. The first time, Chrome may ask your permission to use MIDI devices. The audio panel, which opens from the status dot at the top right, says which devices it sees.

## Listening to one part at a time

When a patch plays several things together, you can hear just one part of it without changing the patch. **Layers**, in the View menu, lists the sounds that add up in a River or in the Speaker, named after the frame that holds them or the module they start from. Each has two buttons, as on a mixer: **M** mutes it, **S** solos it and silences the others. The same commands are in a cable's right-click menu. Right-click a module and **Listen here** lets you hear only its output, even in the middle of a chain: the oscillator before the filter, for example.

This is only listening: the patch stays as it is, there is nothing to save, and a moment always records the whole patch. Silenced cables get darker, and while you isolate something the bar at the top says so, with **Listen to everything** to go back to the whole patch. Two sounds that have entered the same module, like two oscillators in the same filter, are one sound from there on: you can separate them only by listening before that module.

## While you play

- The sound starts only when the audio is on: the **Start** button at the top.
- When the focus is in a text field, such as the Studio search, the keys type and do not play.
- If the audio lags a lot, look at the audio panel: with Bluetooth headphones or speakers the latency goes up to around a quarter of a second, and piezo has no say in it.
