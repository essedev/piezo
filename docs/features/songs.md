# Songs

A song is created, changed and rendered through the MCP tools, and written and played by hand in the page (P5). Model and validation are in `backend/app/songs/schema.py`, beats to seconds in `timeline.py`, tables in `models.py`, render and mix in `render.py`, tools in `backend/app/mcp/song_tools.py`. The page works on the same document (#The page (P5)).

## The document

A song is a JSON document with its own `schema_version` (today 1), saved in `song.document`:

- `tempo_bpm` (from 20 to 400) and `meter` (`beats` and `unit`, like 3/4). The beat is always a quarter note: the meter serves to count bars, it does not change the length of a beat. One tempo for the whole song.
- `length_s` fixes the duration in seconds regardless of the tempo and takes precedence over `length_beats`. For a video, pass the ratio between frames and fps, without rounding the beats. At 48 kHz, 654 frames at 30 fps give 21.8 s, that is 1,046,400 samples per channel. The engine rounds to the nearest sample, halves upwards. Notes past the end stay in the document.
- Without `length_s` the optional `length_beats` applies. If both are missing, the song lasts until the end of the last note plus 2 seconds of tail, like a moment.
- `tracks`, at most 16. Every track has an `id` in lowercase ASCII unique in the song, a `name`, its own copy of the patch (`patch`, whole, with layout) and the optional link to the saved patch it comes from (`source_patch_id`, never read to play), `gain_db` (from -60 to 12), `pan` (from -1 to 1), `muted`, an optional level curve (`level`, P3), the clips, the automation curves and the scene events (`scenes`, [scenes](scenes.md) #Songs (S4)).
- A clip (`start_beat`, `length_beats`, `notes`) holds notes with the beat relative to the start of the clip (`beat`, `note`, `velocity`, `length_beats`). A note that goes past the end of the clip is cut there; a note that starts after the end is refused. With `loop_beats` (P1) the notes are a loop of that length, repeated until the end of the clip: every pass is a clip of its own, which cuts the notes held past its end, and the last pass is cut by the end of the clip (`Clip.played` in `backend/app/songs/schema.py`). A kick on every beat for 24 bars is a single note, `loop_beats` 1, `length_beats` 96. A track plays several voices with a single Keyboard through the Crossroads (`router`, P2), a module that lets through only the notes of a range: a drum kit is a track with one Crossroads per drum, each on its own note, and with a polyphonic Keyboard hits played together each reach their own drum (its Studio page explains it). It is a module and not two new parameters of the Keyboard: new parameters would have made saved patches invalid and required a patch v5.
- A curve (`module`, `param`, `points` in order of beat) turns a knob of the track's patch: it holds the value of the first point from the start of the song, goes in a straight line between two points, holds the last one after the last point; two points on the same beat are a jump. A parameter has at most one curve.

The track has its own copy of the patch for the same reason as the moment: the saved patch gets overwritten, and the song must keep sounding as it was written.

Limits: 5 minutes, 20,000 played notes (the repetitions of loops count), 256 clips and 32 curves per track, 2000 points per curve, notes of at least 5 ms, 200 songs per user. `song_errors` checks everything together (patches against the catalog, curves against the parameters and their ranges, ids, duration) and returns every problem in a sentence.

## From beats to the engine

Every track becomes a moment as long as the song (`timeline.py`), and from there the rule of moments applies ([moments](moments.md) #The render): a beat lasts `60 / tempo_bpm` seconds, the notes of the clips become notes in seconds, curves become parameter changes in steps every 10 ms along the ramps (a single step on flat stretches and jumps), which the modules smooth like a knob turned by hand. Scene events become glides at the same rate ([scenes](scenes.md) #Songs (S4)). The same conversion exists in TypeScript for the page (`engine/bindings/js/song.ts`: notes, parameter changes with scenes, level steps, duration), with the shared cases in `contracts/songs/` that run in Vitest and in pytest: page and backend give the engine the same events, number by number.

## Mix (P3)

The mix is the sum of the tracks, each scaled by its gain and its balance, with additions that act on the audio after the engine, like the gain (`backend/app/songs/mixing.py`); the separate tracks include gain, balance and level.

- **Track level.** `level` is a curve in dB over `gain_db`, from -60 to 12, with the rules of the knob curves: straight between points, the first value from the start, the last one after the end, two points on the same beat for a jump, steps every 10 ms. The bottom of the scale is silence, not -60 dB: a track that enters or leaves is a curve, and `muted` remains the muting of the whole track. The steps fall on the sample with the same rounding as the engine.
- **Limiter.** `limiter_db` on the song (from -12 to 0 dBFS, absent if off) keeps the peaks of the mix under that ceiling: it looks 5 ms ahead, decides the gain every 64 samples and lets it return in 120 ms. Under the ceiling no sample changes. The measures, the FLAC and the embedding of the mix come after the limiter.
- **Final loudness.** `loudness_target` on the song (from -24 to -6 LUFS, absent if off) brings the mix to that loudness before the limiter, which is always on when there is a target (at the ceiling of `limiter_db`, or at -1 dBFS). The limiter takes away a little loudness: the gain is measured once more on what it gave and corrected, and the mix lands within a few tenths of a LU of the target. Released music lies between -14 and -9 LUFS.

## Mix balance

The report of every song render tells the agent whether the mix is balanced (`backend/app/render/loudness.py`): listening to the first drafts, on December 4, 2026, found basses that covered everything and mixes that were too quiet, and the agent had no way to notice.

- **Loudness** in LUFS (ITU-R BS.1770-4: K weighting, overlapping 400 ms blocks, gates at -70 LUFS and 10 LU below the mean), for the mix and for every track as it is heard in the mix, after gain, balance and level. The K weighting is applied as a one second impulse response, by convolution: the same filter as the standard, without a sample by sample loop in Python.
- **Bands**: the share of energy between 20 Hz and 20 kHz in five bands (`bass` below 120 Hz, `low_mid` up to 500, `mid` up to 2000, `presence` up to 8000, `air` above), for the mix and for every track.
- **Warnings** (`balance` on the mix), rules of thumb for electronic music to be tuned with the judgments: `bass_heavy` above 65% below 120 Hz, `dark` under 5% above 500 Hz, `quiet` below -16 LUFS, `loud` above -7. A song with a `loudness_target` chose its level: instead of the last two it gets `under_target` when the mix ends 1.5 LU or more below it, because its peaks keep the limiter busy. Each says what to do. `master` (`gain_db`, `limited_db`) says how much the final loudness raised the mix and how much the limiter held back its loudest point. The MCP instructions ask to balance with the gains and filters of the tracks until the warnings disappear, then to give the song a `loudness_target`.
- The page plays the song without final loudness or limiter: for loudness the render has the last word.

## The render

`render_song` renders the current version of the song: every track that is not muted on an engine of its own, from start to end, then summed into the mix in float32, in the order of the tracks, each scaled by gain and balance:

```
left  = 10^(gain_db / 20) * min(1, 1 - pan)
right = 10^(gain_db / 20) * min(1, 1 + pan)
```

It is a balance, not a panning law: the tracks are already stereo, and at pan 0 and 0 dB they reach the mix intact, so a song of one track sounds like that track. Without `limiter_db` or `loudness_target` the mix has no limiter (#Mix (P3)): if it clips, the measures say so (`clipped_ratio` and the sentence in `hearing`) and the FLAC cuts at full scale.

The engine in wasmtime renders polyphonic patches in about real time (a pad with reverb: 16.7 s for 19.8 s of audio on a Mac), so a long song takes minutes. The render is a job of the process, in the background:

- `render_song` creates a `song_render` row with a copy of the document (the song can change while it renders), starts the job and waits at most `wait_s` seconds (20 if missing, at most 50); if it is not done it answers with state and progress, and `get_song_render` follows it with the same wait.
- States: `queued`, `rendering` (with `progress` from 0 to 1, one track at a time plus the mix), `done`, `failed` (with the reason in words: a song without notes and without duration, every track muted, engine changed halfway, server restarted).
- The tracks go through the lock of the renders, one at a time, like the moments: between one track and the next the render of a moment can go ahead.
- One render per song version, engine, loop mode and separate tracks: asking again returns the same one (also while it runs). At most 3 renders waiting or running per user.
- Kept: a render the user has judged no longer expires, it and the files of its mix ([drafts](drafts.md) #Songs you can judge (G3)). The public link still expires after a day. If the link or one of the requested tracks has expired, a new request makes another render. Every finished render carries the CLAP embedding of the mix, and the song keeps that of its most recent render.
- When the job is done the report gives the links to the FLAC and WAV of the mix and, with `stems`, to the ZIP and to every track (`audio_file`, [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #audio_file), the hash of the samples of each, all the measures of the mix and the main measures of every track. Over time ([moments](moments.md) #Measurements over time): the mix has a point per bar (`curve`, with beat and bar number counted from 1) and the onset times, every track its level per bar (`levels_dbfs`). Balance (#Mix balance): `loudness_lufs` and `bands` for the mix and for every track, `balance` with the warnings on the mix. `render_song` and `get_song_render` with `window` (`start_beat`, `end_beat`) also measure a stretch of the mix by itself, decoded from the FLAC until the file expires; both with `cues` compare the onsets of the mix and of the tracks with the cues of a video ([drafts](drafts.md) #Bridge with a video tool (M1)). Renders and files expire after 24 hours and are really deleted: they can be made again bit for bit from the document with the same engine.
- The backend is a single process: jobs live in `app.state`, and at startup the renders left waiting or running become `failed` (`fail_interrupted`).

### Formats and loops

- `mix.audio` is the 16-bit stereo FLAC also used for listening and for CLAP. `wav_url` is the 24-bit PCM WAV. Both at 48 kHz, encoded separately from the float32 samples after final loudness and limiter. The 16-bit FLAC of old renders does not hold the precision the WAV needs: that is why both files of the mix are kept, and the render is made again when the WAV is missing. `frames` counts samples per channel.
- With `stems: true`, `stems_zip_url` downloads the active tracks in order, numbered, each as a stereo float32 WAV at 48 kHz from sample zero to the end of the song. Summing them in order in float32, without other gains, gives exactly the mix before final loudness and limiter, even with peaks above 0 dBFS. The hashes and measures of the tracks refer to these samples. The ZIP is prepared on request on temporary disk, one track at a time, with a token distinct from the mix's. The 1 GiB quota includes the two copies of the mix and the temporary tracks, which take about 23 MB per minute each. The links expire together, even if the mix is kept.
- With `loop: true` the engine releases the notes held at the cut and goes on for two more seconds at most, without exceeding one pass. For every track it adds the tail to the start keeping the last level, with a cosine fade on the first millisecond of the attack and on the last 50 ms of the tail. The limiter looks past the joining point too. The file has the same number of samples as the normal version. To repeat an exact number of bars it is better to fix the duration, otherwise the two seconds of the automatic duration remain.

## MCP tools

Reading (`patch:read`): `list_songs` (with the last judgment), `get_song` (every track in short, the warnings, the judgments; with `track_id` one track whole, with `include_patches` the whole document), `search_songs` (by description or by likeness to another song, on the embedding of the mix), `render_song`, `get_song_render`, `list_example_songs`, `get_example_song`. Writing (`patch:write`): `copy_example_song`, `create_song` (title, tempo, meter, duration, limiter, final loudness and all the tracks in one call), `update_song` (title, tempo, meter, duration, limiter, final loudness; `length_beats` 0 goes back to the automatic duration, `no_limiter` and `no_loudness_target` turn them off), `set_tracks` (one or more tracks in a call, all or none: a new id adds the track, an existing one changes only the fields passed; clips, curves and scene events are replaced whole), `restore_song` (back to the document one of its renders heard, as a new version), `remove_track`, `delete_song` (soft delete). What a track plays comes from one of four sources: `voice` (a voice by its id, a factory one too, with `polyphony`, `knobs` and `space`, the room around it; [subpatch](subpatch.md) #Factory voices), `patch` as JSON (completed as in `render_patch`), `patch_id` (a saved patch) or `from_live` (the live patch as it is now). `length_s` in `create_song` and `update_song` is the exact length for a picture; 0 takes it away, and so does a new `length_beats`. Every change reads the whole song again and validates it: if something is wrong nothing changes, and the error lists the problems. `expected_version` refuses the change if the song is no longer at the version that was read.

Answers are short, because a model pays for every line it reads: a change returns the song's head and the tracks it touched, a render its loudness, bands and balance warnings, and `detail` adds everything measured. `warnings` (`arrangement_warnings` in `backend/app/songs/instrument.py`) say what would be lost in silence: more notes at once than the keyboard's voices, notes outside the range a factory voice is made for.

Changes to a song have neither undo nor history, unlike the live patch; the way back is `restore_song`, as long as the render lasts. The tools that replace (`update_song`, `set_tracks`, `restore_song`, `remove_track`, `delete_song`) are declared destructive, so a client can ask for confirmation. Songs never touch the live patch.

## Example songs

piezo comes with four finished songs, made only of factory voices: two for a picture (`first-light`, 30 s, and `undertow`, 48 s), with an exact length and something on every cue, and two seamless loops (`second-cup`, a quiet bed for a voice-over, and `last-bus-home`, for a game). They are there to be heard, to be copied and changed, and to be read by an agent before it writes its first song.

- **Where.** `patches/songs/`: `manifest.json` with the order, the title, the description in the two languages, the use and the cues; a file per song with the arguments of `create_song`, not a song document. `backend/app/songs/examples.py` builds the documents once per process (`SONGS_DIR`).
- **Who uses them.** The page's API lists and copies them; over MCP `list_example_songs` lists them, `get_example_song` gives the arguments as they are written, `copy_example_song` puts a copy in the library.
- **What a new one must hold** (`backend/tests/test_example_songs.py`): no arrangement warnings, no balance warnings, within 1 LU of its loudness target, a level that moves by 2 dB or more on every cue, whole bars and no hole at the seam in a loop.
- **Audio.** `backend/scripts/render_examples.py` renders them to `docs/audio/`, the files the README links.

## Page API

Under `/api/songs`, with the session cookie and the Origin check (`backend/app/songs/router.py`). Songs are written by the MCP clients and by the page, which lists them, writes them by hand, listens to the mixes and records the judgments.

- `GET /api/songs`: the songs, the last changed first, each with tempo, meter, duration, tracks, the last render that can be listened to (measures, curve per bar, `audio_url`, `kept`) and the last judgment.
- `GET /api/songs/{id}`: the same, with the tracks (without patches), the renders that can be listened to (at most 10) and all the judgments.
- `POST /api/songs/{id}/renders` starts or retrieves the render of `expected_version`, with optional `loop` and `stems`. If the version has changed it answers 409, beyond three jobs in progress 429.
- `GET /api/songs/{id}/renders?loop=false` retrieves the last job of that mode, or null. `GET /api/songs/{id}/renders/{render_id}` follows that one. Both give state, progress, any error, the version of the render and the current version, availability and expiry of the files, without public tokens.
- `GET /api/songs/{id}/renders/{render_id}/download/{format}` downloads `wav`, `flac` or `stems.zip` with the owner's session. A kept render stays downloadable even after the MCP links expire; only the separate tracks still expire.
- `GET /api/songs/{id}/renders/{render_id}/audio`: the FLAC of the mix; 404 if the render has expired, 409 if it is not finished.
- `POST /api/songs/{id}/renders/{render_id}/annotations`: a judgment like that of moments; it keeps the render. 422 for an empty judgment, 409 beyond 400 kept renders.
- `POST /api/songs` (`title`, optional `document`): a new song, empty if it carries no document; 409 beyond 200 songs.
- `GET /api/songs/examples` and `POST /api/songs/examples/{id}`: the songs piezo comes with (#Example songs), and a copy of one in the library; 404 for an unknown id, 409 beyond 200 songs.
- `GET /api/songs/{id}/document`: the whole song, its patches upgraded to today's schema, with the version.
- `PUT /api/songs/{id}/document` (`document`, `expected_version`, optional `title`): saves the whole document over the version that was read; 409 if it changed in the meantime (an agent, another page), 422 with every problem if it is not valid.
- `DELETE /api/songs/{id}`: soft delete, like `delete_song`.
- `DELETE /api/songs/{id}/annotations/{annotation_id}`: soft delete; the render stays kept.
- `GET /api/songs/{id}/similar?limit=`: the other songs that sound most like this one; 409 if the song has no embedding yet.

## The page (P5)

A feature that can be turned off in `FEATURES` ("Songs"). On the home the Songs section lists the songs, opens a new one, and shows the example songs: one opens as a copy in the library. `/songs/<id>` is the song's screen (`frontend/src/features/songs/`).

- **Timeline.** One row per track under the ruler of the bars: the clips with their notes (the repetitions of loops included), the curves of knobs and level, the scene events; name, Mute and Remove on the left. A click in a row creates a clip of one bar from the start of the clicked bar (or opens the one that is there), a click on a clip opens the piano roll. "Add track" copies a saved patch, with the link (`source_patch_id`), like `set_tracks` with `patch_id`.
- **Piano roll.** Two octaves on a grid of sixteenths: a click on a step puts a note one step long, or removes it if one starts there. Beside it, the length of the clip in bars, the loop (`loop_beats`) and Delete. Edits are pure functions on the document (`lib/edit.ts`), saved at once one after the other, each over the version of the previous one: a refusal (an agent changed the song, an invalid document) stops the saves and offers to reload.
- **Playing.** The song plays in the page with the same engine: a separate worklet (`frontend/src/audio/song-worklet.ts`) holds one engine per track and passes it notes and parameter changes block by block like `renderMoment`, from the same events as the backend (`engine/bindings/js/song.ts`): every track sounds sample by sample as in the render, and a test checks it on the shared cases. Then it sums the tracks by gain, balance and level steps; the limiter is not there, for peaks the render has the last word. While the song plays the live patch fades out, and the level in the bar is the song's (`levels()` in `audio-engine.ts`). If the audio was off, playing a song or a render turns it on only for that, and it goes off again at the end: the open patch does not start to sound by itself. A song plays from the start.
- **How many tracks.** Measured with `experiments/song-load/measure.ts`: the heaviest track of a real song costs 1.2% of real time on a Mac with Apple Silicon, sixteen tracks 19.5%. One engine per track holds the maximum of 16 tracks.
- **Export audio.** The song's page and every draft card can start a render on the server, also as a loop and with the separate tracks. The page waits for the saves to finish, shows queue, progress or the reason of a failure, and retrieves the most recent job of the chosen mode when it is reopened. When the job is done the mix, with final loudness and limiter, can be played and downloaded together with the tracks, if any. If the song changes, it shows the version of the render and hides the downloads that are out of date. The files go through the user's session.
- Not there yet (in the [BACKLOG](../BACKLOG.md) #Songs in the page): playing from a bar, dragging clips and notes, writing curves, level and scenes by hand.

## Tests

- `backend/tests/test_song_taste.py`: with real Postgres and CLAP, the embedding of the render and of the song, the page API (list, listening, judgment, a render kept after the others expire, likeness, deletion), the judgments read over MCP and `search_songs`, `embed-missing` on songs rendered without the model.
- `backend/tests/test_songs.py`: clips in seconds cut at the end, loops cut at the pass and at the clip (and a loop rendered identical to the same notes written out), steps, jumps and holds of the curves, the law of the mix, the errors of the document. With real Postgres and tokens an agent creates a song from a patch as JSON and a saved one, renders it with separate tracks (the FLAC is the sum of the downloaded tracks within the 16-bit steps), finds the same render again, changes a track with and without `expected_version`, mutes it and renders again, changes tempo and title, removes a track and deletes the song; a song that cannot play fails with the reason; `patch:read` is enough to read and render; a restart fails the interrupted renders.
- `backend/tests/test_song_page_api.py`: the document created, read and saved by the page, with conflicts and errors.
- `backend/tests/test_song_arranging.py`: what an agent does while it arranges: several tracks in a call, all or none, the room around a voice, a render against a video's cues, the way back to a render.
- `backend/tests/test_example_songs.py`: the example songs rendered and held to the rules above, listed, read and copied.
- `backend/tests/test_loudness.py`: the loudness against the reference tone of the standard, the bands, the warnings and the final loudness under the ceiling.
- `backend/tests/test_song_mixing.py`: the level curve (faded to silence, jump), the limiter (peaks under the ceiling, nothing changed below it), an agent that fades a track and limits the mix, and one that reads the warnings about a bass that is too loud and brings the mix to its loudness.
- `backend/tests/test_song_exports.py`: the 24-bit WAV, the exact sum of the tracks in the ZIP, the continuity of the loop and the energy of the tail at the first attack.
- Page, with Vitest: `frontend/src/features/songs/lib/edit.test.ts` (tracks, clips, notes, lengths and loops), `song-player.test.ts` (every case of `contracts/songs` played by the worklet identical to `renderMoment`, the mix by gain, balance and level, muted tracks left out), the states of the render and the separate expiry of the tracks.
- Page, with Playwright: `songs.spec.ts` (a new song, a track from a saved patch, a clip, four notes, played and stopped, found again after a reload; an example copied, its level in the bar, the audio off again at the end), `song-export.spec.ts` (listening, download of the three formats and loop, then a tempo change that hides the outdated downloads), `drafts.spec.ts` (the render of a draft without audio).
