# Sub-patches and exposed knobs

Built in M9 (S1 sub-patches, S2 exposed knobs, S5 voice library; history in [CYCLES](../CYCLES.md) #Cycle 11). The need came from use: one real patch had 76 modules, 30 of them only to count time; a drum kit was made of twelve separate documents; an agent rewired oscillator, envelope and filter for every voice. The [concept](../concepts/concept-d-musica.html) (in Italian) has the mockups.

A sub-patch closes a group of modules into a single module, with its jacks and a few exposed knobs. The engine does not change: page and backend unroll sub-patches into modules and cables before handing it the patch.

## The document (patch v4)

- **Definitions.** `definitions` (absent when there are none, like `layout.frames`) maps an id (lowercase ASCII like module ids) to a definition: `name` (at most 60 characters), optional `source_patch_id`, the link to the saved patch it comes from, never read to play, and `patch`, a whole patch (modules, cables, layout, frames) that is its inner face.
- **Instances.** A module whose `type` is `sub:<definition id>` is an instance: `{ "id": "struttura-1", "type": "sub:struttura", "params": { "bpm": 128 } }`. Its `params` are the values of the exposed knobs. Several instances of the same definition share it: changing the inside of one changes them all.
- **A copy, not a reference.** The definition is a copy inside the patch, as the tracks of songs have their own patch: changing the saved source patch does not change the patches that use it, and a patch always sounds as it was written. "Update from the library" is an explicit operation (`set_definition` with the saved patch read again).
- **Jacks.** Inside the definition, two module types the engine does not know: `inlet` (Inlet, one outlet `out`) and `outlet` (Outlet, one inlet `in`). Every Inlet is an input jack of the instance and every Outlet an output jack, with the module's id as the jack's id and in the order of the modules. The signal of a jack is derived: for an Outlet that of the output that reaches it, for an Inlet that of the first input it feeds (audio if none).
- **Names.** Every module can have an optional `label` (at most 40 characters): on an Inlet or an Outlet it is the name of the jack, on an instance the name the panel shows in place of the definition's, on another module the name chosen by the user ("Kick" instead of "tamburo-1").
- **Exposed knobs** (S2). `macros`, in the inner patch, lists the knobs of its face: `{id, label, min, max, default, unit, scale, targets}`, `scale` `linear` or `log` like the parameters of the catalog, `targets` a list of `{module, param, min, max}` on inner modules. The ids of the knobs and of the input jacks share one space, like parameters and inlets in the catalog, and do not repeat.

Any v4 patch can be a definition: its Outlets, its Inlets and its exposed knobs are the face with which it enters another patch. Played by itself, Inlets and Outlets carry nothing and the exposed knobs do not touch the parameters: it sounds as it is written.

**Why `sub:<id>` in the type and not a `definition` field.** The concept proposed `"type": "subpatch", "definition": "struttura"`. With a type that names the definition, the instance has the same shape as every other module, and everything that reads a module through its type today (validation of operations, patch check, footprints, panels, arrangement, summaries for the LLM) works with a catalog of the patch: the engine's catalog plus one synthesized entry per definition (`patchCatalog` in TypeScript, `patch_catalog` in Python), with jacks from the Inlets and Outlets and parameters from the exposed knobs. With one more field, every reading of the type would have had a branch of its own.

## Unrolling

`unrollPatch` (`engine/bindings/js/unroll.ts`) and `unroll_patch` (`backend/app/patch/unroll.py`) turn a v4 patch into the sounding part the engine knows, with the same rules, checked by the shared cases in `contracts/unroll/`:

- Modules outside the sub-patches stay as they are. Every inner module of an instance becomes a module with id `<instance>/<module>` (`struttura-1/pendolo-1`): stable as long as instance and module exist, so `syncPatch` keeps the state of the modules that do not change and the sound does not restart. The engine orders calculations and sums by sorted ids, and the order of ASCII bytes is the same in both languages.
- The ids of the unrolled patch follow a wider rule than the patch's: one or two segments of lowercase ASCII separated by `/`. A patch cannot have a module with `/` in its id, so an unrolled id never coincides with one of the patch.
- Inlets and Outlets disappear, and the cables that cross them are joined: an outer cable to the jack `x` and an inner cable from `x` to an inner module become a cable from the outer module to the inner one, with the depth of the inner cable if it ends on a parameter; an inner cable to the Outlet `y` and an outer cable from `y` become a cable from the inner module to the outer one, with the depth of the outer cable. Several cables in the same jack become several cables, which the engine sums as at every inlet. An Inlet connected straight to an Outlet connects the two outer modules.
- Two paths that give the same unrolled cable: towards a parameter the depths add up (above 1 is an error of the patch), towards an inlet it is an error of the patch, because the engine does not hold two equal cables.
- An exposed knob sets its inner parameters: the position of the knob in its travel (linear or logarithmic according to `scale`) becomes the same position between `min` and `max` of the target, in the travel of the target parameter (logarithmic if the parameter is); an integer parameter is rounded to the step. An inner parameter that is not a target keeps the value written in the definition. Logarithm and exponential are written with the four basic operations only, in the same order in both languages: the math libraries of JavaScript and Python may differ in the last digit, and page and backend must give the engine the same numbers.
- A cable to an exposed knob reaches all its targets: one cable per target, with the depth scaled by the part of the travel the target covers (a target that covers half the travel of its parameter receives half the depth). It is exact because the engine adds modulation in the knob's travel, and the correspondence between exposed knob and target is linear in that travel.
- Polyphony comes by itself: after unrolling every inner module takes its voices from its cable, as always.

Unrolling also returns how to reach the parameters of the original patch in the unrolled one, for events over time: a parameter change on `struttura-1.bpm` (an exposed knob) becomes a change for every target, with the value translated; `struttura-1/pendolo-1.bpm` reaches an inner parameter directly. The automation of `render_patch` and `render_audio`, the curves of songs and the recall of scenes use it.

Where it happens: in the page in `AudioEngine.sync`, before the comparison of the structure (exposed knobs become events on the inner parameters, without rebuilding the graph); in the backend in `app/render/engine.py`, before every render, so moments, `render_patch`, `render_audio` and songs. The identity test stays on the unrolled patch: the engine does not know that sub-patches exist.

## Operations

Every change goes through an operation with its inverse, in TypeScript and in Python, with the cases in `contracts/operations/`:

- `set_definition {id, definition}` creates or replaces a definition; `remove_definition {id}` removes it, refused if an instance uses it. Like `set_frame` and `remove_frame`.
- The operations on modules, cables, parameters, frames and names (`add_module`, `remove_module`, `move_module`, `connect`, `disconnect`, `set_amount`, `set_param`, `set_frame`, `remove_frame`, `set_label`) accept an optional `definition` field: they apply to the inner patch of that definition, with the same rules. This is how one works inside a sub-patch.
- `set_label {module, label}` names a module, `""` removes the name (a string and never `null`, so the operation stays the same in both languages even where empty fields are left out).
- `set_macro {macro}` and `remove_macro {id}`, almost always with `definition`, create, change and remove an exposed knob. A module moved by an exposed knob cannot be removed while the knob is there.
- After every operation, a patch with sub-patches must still unroll into something the engine plays: a double cable to an inlet, or depths that add up above 1, make the operation refused.
- After every operation that changes the face of a definition (a jack or a knob removed or changed), the instances realign in the same operation: new knobs take the default, removed ones disappear, a value outside the new range is brought inside, and cables to jacks or knobs that are gone are disconnected. The inverse puts back definition, values and cables, in this order, so undoing goes exactly back to before.
- `add_module` with `type` `sub:<id>` adds an instance; the definition must exist.
- Making a sub-patch from a selection is a group of operations, one undo step: `set_definition` (the chosen modules with their inner cables, an Inlet for every jack that receives from outside, an Outlet for every output that goes outside, the positions brought to the top left corner), `remove_module` of the chosen modules, `add_module` of the instance where they were, `connect` of the outer cables to the new jacks. Jacks that receive the same outer cable share an Inlet.

## Page

- The instance is drawn like every module, from its entry in the catalog of the patch: name (the `label` or the definition's), the type "sub-patch", the exposed knobs, the jacks; the family is that of the inner module that sounds first towards an Outlet, `sound` if there is none.
- A double click on the instance (or "Open the sub-patch" from its right button menu, or its type "sub-patch" on the panel) goes inside: the canvas shows the inner patch, with a path at the top (the patch, then the sub-patch) and "Leave the sub-patch"; Esc leaves. Changes made inside carry `definition` (`frontend/src/features/subpatch/`), and the page hears the whole patch while one works inside. An inner Porthole or Rainbow shows the instance one entered from. If the instance or the definition disappears (an undo, another client) the canvas goes back to the patch.
- Inside a sub-patch the right button menu of a module has an "Expose" entry for every parameter (an exposed knob over the whole travel, at the current value, named after module and parameter) and "Remove the exposed knob" for those already exposed. Several targets for one knob are given today over MCP (`set_macro`).
- With several modules selected (box with Shift), "Make a sub-patch" in the menu of the selection, or of a single module, asks for the name and makes the group of operations above; inside a sub-patch it is not there, because a sub-patch does not contain others.
- Isolating layers works on the patch: outside, a sub-patch is a module like the others, and the engine silences the unrolled cables that a cable has become; inside a sub-patch the Layers panel is not there.
- The palette and the canvas menu offer Inlet and Outlet only inside a sub-patch, and outside the sub-patches of the patch as modules to add.

## MCP

- `get_catalog` remains the engine's catalog; `get_patch` gives the definitions with their face (jacks and exposed knobs) and, in the summary, every instance with the name of its definition. `get_patch` with `definition` reads the inner patch of a definition, with boxes and summary like the live patch.
- `apply_operations` accepts the new operations and `definition` on the others; `add_module` accepts `sub:<id>` and `definition`.
- The server's instructions explain when to use a sub-patch (a block that repeats or makes sense by itself, such as the counting of time or a drum voice), the jacks, the exposed knobs and that the inside is shared among the instances.

## Voice library (S5)

A voice is a saved patch that can enter another one as a sub-patch: at least one Outlet (without it, it would not be heard inside another patch) and no sub-patch inside, because they do not nest. There is no type or field for it: the shape of the patch says so (`is_voice`).

- **Adding.** `insertVoiceOps` (`frontend/src/features/subpatch/lib/voice.ts`) and `insert_voice_ops` (`backend/app/patch/voice.py`), with the cases in `contracts/voices/`: a `set_definition` with the copy of the voice (modules, cables, layout and exposed knobs; scenes and `tempo` stay in the voice, they belong to a patch that plays), the voice's name and `source_patch_id`, then the `add_module` of the instance. The id of the definition comes from the name as in "Make a sub-patch". If the patch already has a copy of the same voice, the new instance shares it: a patch holds a single copy of every voice, and a newer version enters only by updating.
- **Updating from the library.** `refreshVoiceOps` / `refresh_voice_ops`: a `set_definition` with the voice read again, the name the definition has in the patch and the same link; the realignment of the instances does the rest, in one undo step.
- **Saving as a voice.** The inner patch of a definition becomes a saved patch (with its jacks and knobs at the first level, which by itself sounds as it is written), and the definition takes the link to the voice just saved.

**The taste of a voice.** A voice cannot be judged by itself: it has no notes, and an Inlet alone makes no sound. Its judgments are those of the moments and song renders that used it, through a definition copied from it (`source_patch_id` in the moment's patch or in the song's tracks) or a moment played on the voice itself (`moment.patch_id`). There is no table for it: the link is already in the judged patches, and a table of voice judgments would have asked the user for one more gesture about something already judged (`backend/app/library/voices.py`). `liked` counts the judgments with positive valence; the list puts the most liked voices first.

- **Page.** A feature that can be turned off in `FEATURES` ("Voices"). In the canvas menu "Voice from the library…" opens the list (`GET /api/voices`: name, taste, jacks and knobs) and adds the voice where one clicked; in the menu of an instance "Update from the library" (if the definition comes from a voice) and "Save as a voice" (if it has an Outlet). Inside a sub-patch they are not there (`frontend/src/features/subpatch/components/voice-dialogs.tsx`).
- **MCP.** `list_voices` (the factory's voices in short, by role if asked; the user's own with jacks, knobs and taste; the definition of the live patch that already holds a copy), `get_voice` (the definition, to put in a patch of one's own), `add_voice`, `refresh_voice`, `save_voice`. A patch given as JSON (`create_song`, `set_tracks`, `render_patch`) takes the default of the exposed knobs it leaves out, as for parameters.

## Factory voices

piezo comes with factory voices, so a new account has something to compose with: `patches/voices/`, a `manifest.json` (name, role, description, polyphony, the notes it is made for, tags) and a patch file per voice. They are read by `backend/app/library/factory.py`, listed next to the user's own by `list_voices` and `GET /api/voices`, and known everywhere by `factory:<id>`, the `source_patch_id` of their copies: the taste, "Update from the library" and `refresh_voice` work as for a saved voice.

- **One face.** Inlets `pitch`, `gate`, `velocity`; outlets `left`, `right`; three to five knobs, all from 0 to 1. Whoever knows one knows them all, and swapping the voice of a track keeps its notes.
- **One level.** Each is calibrated on a phrase of its role, so that tracks at 0 dB start balanced: a kick at about -24 LUFS, basses and melodies at -27, pads at -29, hats at -33. The numbers are low on purpose: an instrument's speaker stands at 0.5, which leaves room for a full chord at full velocity, and the song's `loudness_target` brings the level back.
- **Instrument.** `instrument_patch` (`backend/app/songs/instrument.py`) puts a voice between a keyboard and a speaker: modules `keys`, `voice`, `speaker`. With `space` (0 to 1) it adds a room beside the voice: a send, a low cut at 180 Hz, a reverb and its return, whose `master` is the amount. The voice still goes straight to the speaker, so its attack does not change; a voice with one outlet gets a cable to both sides, since the room takes the inlet the speaker otherwise fills by itself. With `space` 0 the room is there and silent, for a curve to open; left out, it is not built. A track of a song asks for it with `voice`, `polyphony` and `knobs`; the page with `GET /api/voices/{id}/instrument`. A user's own voice works too, when it has an inlet called pitch or gate, or by the Italian names of those jacks; it plays four notes at once unless told otherwise.
- **Tests.** `backend/tests/test_factory_voices.py` plays every voice over its range, soft and hard, with a full chord, with each knob at both ends: it must sound, end, follow velocity, never clip, and sit at the level of its role. A new voice needs its entry in the manifest and passes there.

## Limits

- One level only: a definition does not contain instances of other definitions and has no `definitions` of its own (in the [BACKLOG](../BACKLOG.md)). Unrolling and two-segment ids stay simple, and the real patches seen so far ask for blocks side by side, not nested.
- At most 32 definitions per patch. The unrolled patch has the same limit of modules as the engine: a sub-patch does not get around it.

## Migration

v4 adds `definitions`, `label` on the modules and `macros`; a v3 patch is a v4 without any of this, and the migration changes only `schema_version`. Scenes arrive in the same v4 ([scenes](scenes.md)). An Alembic migration as for v3 ([DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #Patch version): the live patch, saved patches, those of moments, those of song tracks and those inside `replace_patch`.

## Tests

- `contracts/unroll/`: the cases of unrolling (cables that cross Inlets and Outlets, jacks with several cables, an Inlet straight to an Outlet, exposed knobs that are linear, logarithmic, stepped and with reversed ranges, cables to exposed knobs, translated events, the two errors of double cables), run in Vitest and in pytest.
- `contracts/operations/`: the new operations and `definition` on the old ones, with the realignment of the instances and the inverses.
- Identity: a patch with sub-patches, unrolled, sounds bit for bit like the same patch written by hand without them.
- Backend: render of a patch with sub-patches, automation on an exposed knob, the operations from the live channel and over MCP on a real Postgres, the v3 to v4 migration.
- E2E: make a sub-patch from a selection, go inside, change a module, leave, turn an exposed knob, undo everything.
- `contracts/voices/`: adding a voice (a copy with the link, an instance that shares a copy already there, an id already taken, accents, an empty name), updating it while keeping the name, the patches that are not voices; in Vitest and in pytest, and in pytest the operations apply to the patch.
- Backend (`backend/tests/test_voices.py`): which saved patches are voices, the taste taken from a judged song and from a moment that use them, `GET /api/voices`; with real tokens an agent adds a voice twice, updates it after the saved voice has changed and saves a sub-patch as a voice.
- E2E (`frontend/e2e/voices.spec.ts`): add a voice from the canvas menu twice, change its inside and bring it back with "Update from the library", save it as a new voice.
