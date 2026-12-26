# Scenes

Built in M9 (S3 scenes of the patch, S4 scenes in songs; history in [CYCLES](../CYCLES.md) #Cycle 11). The [concept](../concepts/concept-d-musica.html) (in Italian) has the mockups.

Different patches are for different worlds of sound; within the same world a single patch is used, with scenes. A scene is a set of knob values with a name; recalling it makes the knobs glide in the chosen time, while the stepped ones, such as the scale, change on the next bar. With sub-patches scenes stay small: they hold the values of the exposed knobs, not those of every inner module.

## The document (patch v4)

- `scenes` (absent when there are none) maps an id (lowercase ASCII) to a scene: `name` (at most 60 characters) and `values`, which maps `"<module>.<parameter>"` to a value. The modules are those of the patch, sub-patch instances included (the parameter is then an exposed knob); never the modules inside a definition.
- Optional `tempo`: `{clock, beats_per_bar}`, the Pendulum that gives the bar (a `clock` module of the patch, or an unrolled id inside a sub-patch, `struttura-1/pendolo-1`) and how many beats the bar has (4 if missing). Without it, the page uses the first Pendulum by unrolled id.
- At most 32 scenes per patch and 256 values per scene. Every value is within the range of its parameter.

## Operations

- `set_scene {id, scene}` creates or replaces a scene, `remove_scene {id}` removes it, like the frames.
- `recall_scene {id, morph_s}`: brings every parameter of the scene to its value, like a group of `set_param`; the inverse puts the previous values back, without a glide. `morph_s` (from 0 to 60, 0 if missing) does not change the patch: it tells whoever plays how to get there. The patch after the recall is the same with any `morph_s`, so undo, history and saves do not depend on the time.
- `set_tempo {tempo}` sets the reference of the bar; without `tempo` it removes it (an absent field, never `null`, like `set_label` with `""`).
- After every operation scenes hold only values of knobs the patch still has, and `tempo` only a Pendulum that is still there: removing a module removes its values and, if it was the Pendulum, the tempo, in the same operation; the inverse puts them back after the module.
- "Save scene" in the page is a `set_scene` with the current values of the chosen parameters (by default, all the exposed knobs and the parameters of the modules outside the sub-patches that differ from the default).

## How a recall sounds

- **Continuous parameters**: they glide from the value they have to the scene's value in `morph_s` seconds, in a straight line along the knob's travel, in steps every 10 ms that the engine smooths, like the curves of songs ([songs](songs.md) #From beats to the engine). The worklet does it, block by block (`frontend/src/audio/knob-motion.ts`), with the shared function that generates the steps (`glideSteps` in `engine/bindings/js/glide.ts`, `glide_steps` in `backend/app/patch/glide.py`, cases in `contracts/glide/`): no DSP in JavaScript, only parameter events, and the steps are computed when the message arrives, never while the engine plays. An integer parameter glides in integer steps. The glide acts on the parameters of the unrolled patch: an exposed knob glides in the parameters it moves.
- **Stepped parameters**: those with a named choice (`options` in the catalog: the scale of the Staff, the waveform of an oscillator) do not glide: they change on the first beat of the next bar. The worklet counts the beats of the `tempo` Pendulum (the rising edges of its output, divided by the subdivision) from when the module was born in the engine: the first beat of every group of `beats_per_bar` is the start of a bar. Without a Pendulum, they change at the end of the glide.
- **Undoing** a recall goes back to the previous values at once, without gliding.
- A recall while another one glides starts from the values the parameters have at that instant.
- The live engine need not know: it receives parameter changes as from a knob. The confirmed patch already has the target values; the page's live session marks `glide` when it applies a `recall_scene` with `morph_s` (its own or another client's: the confirmation of its own does not repeat it), and `AudioEngine.sync` sends the worklet the glide in place of the immediate changes. The `tempo` Pendulum reaches the worklet at every change of structure or bar.

## Page

The scenes bar, a feature that can be turned off in `FEATURES` ("Scenes"), at the bottom center of the patch's canvas, between the zoom controls and the minimap (not inside a sub-patch nor in the immersive view): a button per scene with its name, "Save scene", the glide time ("at once", 1, 2, 4 or 8 s) and "Bars from", the `tempo` Pendulum among those of the patch and of its sub-patches. A click on a scene recalls it; the right button opens rename, "Rewrite with the knobs as they are now" and delete. "Save scene" holds every exposed knob of the sub-patches and every other knob away from its default, except the voices of the Keyboard. The lit scene is the one whose values all the knobs it holds are at: there is no separate state, it is derived from the patch (`frontend/src/features/scenes/`).

## Songs (S4)

A track has `scenes`, events `{beat, scene, morph_beats}` in order of beat (at most 256, `morph_beats` from 0 to 256, 0 if missing), in place of curves written by hand for every knob; the scene must exist in the track's patch. Both in the backend's render (`backend/app/songs/timeline.py`) and in the page (`engine/bindings/js/song.ts`) an event becomes parameter changes on the unrolled patch, like a recall in the live patch:

- continuous parameters glide with `glide_steps` from the value they have at that instant to the scene's value in `morph_beats` beats; an exposed knob glides in the parameters it moves;
- stepped parameters change on the first beat of the next bar of the song's grid (`meter`), or on the event's beat if it already opens a bar;
- every parameter is held by whatever started last: a curve segment (from a beat with points to the next one, or the hold after the last point) or a scene event (from its start, or from the bar for stepped parameters). An event that arrives while another glides starts from the value reached; a curve point after the event takes the knob back; at the same instant the scene wins.

Without scene events curves remain changes on the patch's knobs, as before: songs already written sound identical.

## MCP

- `get_patch` gives scenes and `tempo`; the server's instructions explain that a scene is the way to change a patch's character over time, and that in a song it is written as an event.
- `apply_operations` accepts `set_scene`, `remove_scene`, `recall_scene`, `set_tempo`. A recall from an MCP client glides in the page like one from the page.
- `set_tracks` accepts `scenes` on the tracks of songs.

## Tests

- `contracts/operations/`: the operations on scenes, the recall and its inverse, the values removed with a module.
- `contracts/glide/`: the steps of the glide (straight lines, integer steps, zero duration, logarithmic scale), in Vitest and in pytest.
- Worklet (Vitest with the real engine): the glide reaches the value in `morph_s`, stepped parameters change on the right beat of a Pendulum.
- Backend (`backend/tests/test_song_scenes.py`): glide, choices on the bar, exposed knobs, a recall during a glide, curve against scene, errors; a song with scene events rendered identical to the same song with the equivalent curves written by hand; with real Postgres and tokens an agent writes the events with `create_song` and `set_tracks` and renders.
- E2E: save two scenes, recall them with a glide, undo.
