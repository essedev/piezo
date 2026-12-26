# Crossroads
note router

A crossroads with a traffic officer: every note takes its own road. The Crossroads lets through only the notes of a range, so one Keyboard plays different voices, each on its own notes: a whole drum kit on one track, a bass below and a chord above.

## How it works

Put it between a [Keyboard](keyboard) and a voice: the Keyboard's Pitch, Gate and Velocity go in, and come out unchanged only for the notes between From note and To note. For the others the Gate stays closed and the Velocity at zero, so the voice behind it does not play. With several Crossroads on the same Keyboard, each with its own range, every note reaches its own voice.

With a Keyboard of several voices, each voice in the cable passes or not on its own: a kick and a snare struck together each reach their voice. With a one-voice Keyboard, a note outside the range also closes the Gate on the one that was playing: for a drum kit, give the Keyboard a few voices.

## Controls

- **From note** and **To note**: the range of notes that passes, as MIDI note numbers (60 is middle C, 36 the C two octaves below). Set them equal and a single note passes: one drum per key.
- **Tuning**: "as it comes" leaves the pitch of the note alone; "from the first note" shifts it so that From note plays as middle C, and each drum is tuned starting from its own note.

Every knob can also be moved by a cable plugged straight into it.

## Jacks

- **Pitch**, **Gate**, **Velocity** in: from the Keyboard.
- **Pitch**, **Gate**, **Velocity** out: to the voice, for example a [Drum](drum) or a sub-patch with its own jacks.

## Try this

- Three Crossroads on the same 4-voice Keyboard, From note and To note at 36, 38 and 42, to three different [Drums](drum): kick, snare and hi-hat, played by a song on a single track.
- One Crossroads from 0 to 59 to a bass and one from 60 to 127 to a pad: the left half of the keyboard plays the bass, the right half the pad.
- Tuning on "from the first note" and a range of one octave to a [Drum](drum): twelve keys, the same drum tuned twelve ways.
