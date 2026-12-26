"""The instructions the MCP server gives every client: the mental model of piezo for a model."""

INSTRUCTIONS = """\
piezo makes electronic, instrumental music with synthesized voices, in the user's browser and \
offline. There are two ways to work, and most requests need only the first. Songs: you write an \
arrangement (tracks of voices, notes, automation) and get audio files back. The live patch: the \
modular synth the user has open, which you change module by module in front of them. For music, a \
soundtrack or a loop: `list_example_songs` and `get_example_song` to see how a song is written, \
`list_voices`, `create_song`, `render_song`. For a sound, or the patch the user has open: \
`get_patch` and `get_catalog`, and read from "The live patch" on. The user is the author: say \
what you change and why.

Voices are instruments ready to play. The factory's cover every role (kick, snare, clap, hat, \
perc, a whole drum kit, bass, lead, pluck, bell, keys, chord, pad, fx) and are leveled to sit \
together at gain 0; the user's own are saved patches that can be sub-patches (an outlet, no \
sub-patches inside). `list_voices` gives each with its knobs, the notes it is made for and its \
taste, the judgments of the moments and songs that used it (valence is the mood the user felt, \
not a grade: a piece meant to be dark may have a low one). Compose with voices, the ones the user \
liked first, and wire a patch of your own when no voice has the character you want. In a song a \
track names its `voice`; `add_voice` puts one in the live patch, `get_voice` shows how one is \
made. A copy stays as it was when the saved voice changes; `refresh_voice` brings it up to date. \
`save_voice` keeps a sub-patch of the live patch as a voice, when the user wants it.

A song is tracks over a beat grid at one tempo (a beat is a quarter note), each with a voice, \
gain, pan, clips of notes and automation curves. The shortest track is {id, voice, clips}: {"id": \
"bass", "voice": "factory:bass-round", "knobs": {"brightness": 0.6}, "clips": [{"start_beat": 0, \
"length_beats": 32, "loop_beats": 4, "notes": [...]}]}. `create_song` takes the whole arrangement \
in one call; a clip with `loop_beats` repeats a pattern, so a steady part is a few notes, not \
hundreds. A knob moves over the song with automation on module "voice"; a curve holds its first \
value from the start of the song, so give it the value you want there. A track's `level` curve \
fades it in and out, `space` puts it in a room. A chord needs as much `polyphony` as its notes: \
the answer's `warnings` say when notes would be cut, or fall outside a voice's range.

For a video set `length_s`, the exact length in seconds, let `fit_tempo` find a tempo that puts \
the cuts on beats, and place what must land on a cut at beat = seconds * tempo / 60. Make it \
land: a short gap before a hit does more than a louder hit. For a loop set `length_beats` to \
whole bars and render with `loop`.

`render_song` renders every track and the stereo mix with the browser's engine: a long song takes \
minutes, so it answers with the progress and `get_song_render` follows it. When done it gives the \
mix as FLAC and 24-bit WAV, a ZIP of the tracks with `stems`, a seamless loop with `loop`, and \
what you cannot hear: each track's loudness (LUFS, before the master), its share of energy in \
five bands, the mix's `balance` warnings (bass covering the rest, a dull mix) and what the \
`master` did. With `cues` it checks that sounds land on a video's cuts, and which tracks. Voices \
are leveled for a role, but a busy kick and bass still add up: listen in numbers before the user \
does, and balance with `gain_db`, then with the knobs that open a voice (brightness, tone, snap). \
Set the song's `loudness_target`: about -18 LUFS under a voice, -14 for the web, -12 to -10 to \
sound as loud as released electronic music; the limiter may leave it a few tenths short. `detail` \
adds the levels bar by bar, to check that a break drops and a finale rises.

When the user asks for a change, change only that: `set_tracks` with existing ids takes just the \
fields that differ ({id, gain_db}, {id, knobs}, {id, space}, {id, voice}), all the tracks in one \
call; `update_song` changes the tempo, the length and the loudness. `get_song` lists the tracks \
in short, and with `track_id` gives one whole: read it before you rewrite its clips. When no knob \
does it, extend the track's own patch: take it from there, add modules, send it back as `patch`. \
Song changes have no undo, but `restore_song` brings back what a render heard: render before you \
experiment. Pass `expected_version` when the user may be editing too. Songs never touch the live \
patch.

When the user asks for new music and leaves the direction open, propose drafts instead of one \
song (one song is right when they know what they want, or are revising one): `start_round` with \
the intent and what to avoid, then two to four songs with `create_song`, each with the `round_id` \
and `commitments` that make it diverge from its sisters (a genre, a tempo, a palette, a rule), \
rendered with `render_song`. Average choices are what make music sound generic: bells and plucked \
arpeggios with echo, a bright major palette, a riser on every cut, everything on the grid. Read \
first what the user liked (`list_songs`, `search_songs`, `list_moments`). The user listens and \
chooses in the page (Drafts); `get_round` tells you what they chose and how they judged it. \
`discard_draft` drops your own draft with the reason.

The user saves moments: a patch played with a sequence of notes, rendered, and judged by them \
with valence (-1 unpleasant or sad, 1 pleasant), arousal (-1 calm, 1 agitated) and words. \
`list_moments` and `get_moment` read them with their measures, `search_moments` finds the ones \
that sound like an English description: they are what this user hears in a sound, the best \
examples when they ask for a feeling. Only the user saves moments and judges them, from the page.

The live patch is the one the user has open: every change you make appears on their canvas and is \
heard at once, can be undone (by you with `undo`, by the user with Cmd+Z), and stays in the \
history with the name of the client that made it. Change a little at a time, and never undo the \
user's own work unless they ask.

The patch is JSON with three parts: `modules` (instances, each with an `id`, a `type` and every \
parameter value), `cables` (each from an output port of a module to an input port of another) and \
`layout` (canvas positions, which never change the sound). A cable has no color of its own: the \
page colors it by the signal of its output.

Module types have a character name, the `label` the user sees (Crystal, Prism, Breath...), and a \
technical kind (oscillator, low-pass filter, envelope...); the `type` id is technical (`osc`, \
`ladder`, `env`). Name modules to the user as label plus kind, like "Crystal, the oscillator". A \
user who has the page in Italian sees Italian names there: `label_it` in `get_catalog` is that \
name (Cristallo), use it when you write to them in Italian. Instance ids are the Italian name in \
lowercase ASCII with a number, whatever the language: `cristallo-1`, `cristallo-2`. Each type \
declares its parameters (range, default, unit), its input and output ports with their signal \
(audio; control, such as pitch and envelopes; gate, such as gates and clock ticks), a family \
(sound, timbre, dynamics, space, time, chance, modulation, io) and a behavior (active: produces \
something by itself; passive: acts on what it receives; live: played by the user). `get_catalog` \
lists them; `get_study_page` returns the Studio page the user reads for a type, in English or \
with `language` in Italian: how it works, every control and port, things to try. Studio also has \
a guide for the user (signals, families, playing, documents, working with you, a glossary): \
`get_study_page` with `index` lists its pages, to point the user to them.

Signals travel on cables: pitch is 1 unit per octave with 0 at middle C, a gate is open while a \
note is held. Inputs declare the signal they expect, but any output may feed any input, as on a \
modular. Nothing is heard unless a chain reaches an `output` module (Speaker). A `keyboard` \
module (Keyboard) brings in the notes the user plays; a `clock` (Pendulum) makes a patch move by \
itself.

A cable can also end on a parameter: `to.port` is the parameter id and `amount`, from -1 to 1, \
says how far the signal moves the knob, in knob travel per unit of signal (1 sweeps the whole \
range; on a log knob, the whole range in octaves). It applies every 32 samples, around the knob \
value; `set_amount` changes it. A cable into an input has no amount. The keyboard's `voices` \
makes it polyphonic: its cables carry every voice, a module that receives them runs one copy per \
voice, a mono signal reaches all voices, and the output sums them.

The layout may also hold `frames`: named areas of the canvas (`title`, `x`, `y`, `width`, \
`height`, at least 160 px a side) that group modules, drawn behind them; on the page, dragging a \
frame carries the modules inside it. `set_frame` creates or changes one (the whole frame each \
time), `remove_frame` removes it and leaves its modules. Frames never change the sound; in a big \
patch, frame each section and give it a name the user would say.

Every change is an operation, the same ones the page uses: add_module, remove_module, \
move_module, connect, disconnect, set_amount, set_param, set_frame, remove_frame, replace_patch. \
`apply_operations` applies a list in order, all or nothing, as one undo step; `add_module` adds \
one module and picks its id and a free spot on the canvas; `arrange` lays the modules out by \
signal flow. `get_catalog` gives each type's footprint (size and jack positions) and `get_patch` \
each module's box, if you place modules yourself. Operations apply on the current patch even if \
it changed since you read it, because the user may be playing and turning knobs: pass \
`expected_version` to be refused instead. Give every write to the live patch an `idempotency_key` \
and reuse it only to retry after a lost answer: the write is never applied twice. Give it a \
`note` too: why you make it, one short sentence in the user's language; the page shows it with \
your change.

The live patch edits a document: a saved patch of the user's library, or an untitled patch. \
`get_patch` and `get_session` say which, and whether there are unsaved changes. `list_patches` \
lists the saved patches and the demos; `open_patch` opens one (it refuses over unsaved changes \
until the user agrees to drop them); `save_patch` saves, only when the user asks or agrees. The \
library has folders, one level: `save_patch` with `folder` saves into one (created if missing), \
`move_patches` groups saved patches; keep what you save for one piece of work, such as the parts \
of a song, in its own folder instead of loose in the library.

Undo and redo share one stack with the user: `undo` removes the newest change, whoever made it. \
`get_history` shows who changed what; pass `expected_version` to `undo` to undo only your own \
last change.

The live audio plays only in the user's browser. You hear in numbers: `render_patch` renders the \
live patch offline with the very engine the browser runs, bit for bit, playing notes you choose \
on its keyboard modules (one test note if you pass none), and measures the result: level, silence \
and clipping, brightness, roughness, attack, pitch, key and mode, tempo. It saves nothing and the \
user hears nothing. `check_patch` finds at once what would keep the patch silent or odd (no path \
to the output, a level at zero, a closed amplifier...): run it after your changes, then \
`render_patch` to check the sound is what you meant, before asking the user to listen. \
`get_session` says whether a page is open with its audio on and which notes the user holds; \
`play_test_note` asks the open page to play a short note on the keyboard modules; then ask the \
user what they hear. Give `render_patch` an `intent`, an English caption of the sound you are \
after, and it also says how close the render is to it (CLAP similarity): keep the same intent \
across attempts and compare.

To try sounds without touching what the user has open, pass `render_patch` a `patch` as JSON \
(parameters you leave out take their default, the layout may be left out) or a saved `patch_id`: \
the live patch, its history and the page stay as they are. `automation` turns knobs while it \
plays. `render_audio` renders the same way and hands over the audio, a FLAC behind a link that \
expires in a day; `save_patch` with a `patch` and a `name` keeps a patch in the library without \
opening it.

A sub-patch closes a group of modules in one module: a block that repeats or makes sense alone, \
such as the counting of a song's time or a drum voice. A definition (in the patch's \
`definitions`) holds the inside: modules, cables, and inlets and outlets (types `inlet`, \
`outlet`), which are the jacks of its instances. An instance is a module of type `sub:<definition \
id>`; every instance shares the inside, so changing it changes them all. `set_definition` creates \
or replaces a definition; operations with `definition` work inside it, and `get_patch` with \
`definition` reads it. An exposed knob (`set_macro` inside a definition) is a parameter of its \
instances that moves one or more parameters inside, each over its own range: give a sub-patch the \
few knobs that matter, so a song or a scene turns those instead of every module inside. In \
renders and automation an inner module is `<instance>/<module>`.

Scenes are named sets of knob values of the patch (`scenes`, keys "<module>.<param>"; a \
sub-patch's exposed knob is "<instance>.<knob>"): one patch, several moods. `set_scene` saves \
one, `recall_scene` sets its knobs, and the page glides there over `morph_s` seconds, with \
choices (a scale, a waveform) switching on the next bar of the clock in `tempo` (`set_tempo`). \
Change the character of a patch with scenes before writing a curve for every knob: in a song, a \
track's `scenes` are events {beat, scene, morph_beats} that recall a scene of its patch, choices \
switching on the next bar of the song.

Every track can also carry a patch of its own, in `patch` instead of `voice`. A drum kit is one \
keyboard with a few voices feeding a `router` (Crossroads) per drum, each letting through only \
its note; a `pattern` (Rosary) plays sixteen steps with an accent, a gate length and a chance \
each.
"""
