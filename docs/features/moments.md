# Moments, renders and features

Built in M5. The code is in `backend/app/moments/` (moments, judgments and search), `backend/app/render/` (render, audio, features and embedding), `backend/app/clap/` (the CLAP model), `backend/app/mcp/moment_tools.py` and, in the page, `frontend/src/features/moments/`; tables in [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #moment. The reasons for the basic choices are in [ARCHITECTURE](../ARCHITECTURE.md) #Key decisions.

## The moment

A moment is a patch played with a sequence of notes: the unit that is heard, rendered and judged. It contains:

- a snapshot of the whole patch (sound and layout), not a reference: the live patch moves on and may never be saved, and a document gets overwritten. The document of origin stays in `patch_id`, if there was one;
- the notes, `{time_s, note, velocity, duration_s}`: start in seconds from the start of the moment, MIDI note (60 is middle C), velocity from 0 to 1 as the Keyboard reads it, duration in seconds;
- the duration of the render (up to 60 s) and, if the user declares it, the tempo in BPM;
- an optional title, the only thing that changes afterwards.

Limits (`backend/app/moments/sequence.py`): at most 1000 notes, a note lasts at least 5 ms, no note starts after the end. Without a duration the moment lasts until the end of the last note plus 2 s of release; without notes the duration is required. At most 2000 moments per user.

The render starts from a new engine, with the patch loaded and the notes from time 0: for a patch that moves by itself (a Pendulum) it is the patch as just opened, not the point of the cycle where the user heard it. That is why the judgment is given listening to the render, not to the memory of the live sound.

Notes reach only the Keyboards: if no Keyboard has a cable at its outlets, the notes change nothing and the moment is what the patch does by itself.

## The render

The same `engine.wasm` as the page, in wasmtime, at 48 kHz like the AudioContext. The rule that turns a moment into samples is in the engine's bindings, once per language: `renderMoment` in `engine/bindings/js/piezo_engine.ts` and `render_moment` in `engine/bindings/python/piezo_engine.py`.

- Seconds become samples with `floor(t * 48000 + 0.5)`, the same floating point operation in both languages.
- Besides the notes, a render can receive parameter changes (`time_s`, `module`, `param`, `value`): the automation of `render_patch` and of the tracks of a song ([songs](songs.md)). Every change is a step, which the module smooths as when the knob is turned.
- Events are ordered by sample; on the same sample first the parameter changes, then the releases and then the presses (a repeated note starts again, on the new values); then by position in their list.
- Events enter the engine's queue block by block, never after the block that contains them has been computed, so the result does not depend on how the render is split. When the queue (1024 events) is full, the render goes up to the block of the event that does not fit and tries again; if it does not fit even then, too many events at the same instant, the render is refused (422).

The identity test `engine/tests/identity/moment.json` (notes off the grid, notes repeated on the same sample, a burst that fills the queue, a parameter change on the sample of a note, and a ramp) gives the same hash in Node and in wasmtime, and `backend/tests/test_render_engine.py` checks that the backend's render gives that hash too. The backend's audio is thus worth the one the user hears.

The render is deterministic, so there is one per moment and engine version (SHA-256 of `engine.wasm`): asking again with the same engine returns the existing one. When the engine changes, `POST .../render` adds a new one and the old one stays, because it is the audio the user judged. With the audio are saved the hash of the float32 samples (left channel, then right, like the identity tests) and the features.

The render runs in a thread, one at a time, so the backend's only event loop stays free: a minute of audio costs about half a second between render and features, and less than 200 MB of memory at the peak.

The audio is kept as 16-bit stereo FLAC in Postgres (`render_audio`), apart from the measures, and the nightly database backup covers it. A minute weighs a few MB at most.

## Features

Measured on the sum of the two channels, in `backend/app/render/` (`features.py` gathers them). Every value carries its unit in its name or is a ratio documented here. `features.version` (today 2) changes when a value changes meaning or computation: the features of an old version are computed again from the saved audio with `python -m app.render.cli refresh-features` (in production `make terra-refresh-features`), on the 16-bit FLAC, so with rounding differences from the float render. There is no mapping to valence and arousal: it is open work on top of these numbers ([BACKLOG](../BACKLOG.md) #Emotions).

- **Level** (`level`): `rms_dbfs` and `peak_dbfs` in dB relative to full scale (0 is the maximum); `loudest_dbfs`, the loudest 43 ms; `clipped_ratio`, the share of samples at full scale, where the Speaker cuts; `sounding_ratio`, the share of time above -60 dBFS; `silent` if there is nothing above -60 dBFS.
- **Brightness** (`brightness`): `centroid_hz`, the center of the spectrum weighted by energy over the frames that sound (a sine is its own frequency, a dark bass a few hundred Hz); `rolloff_hz`, below which 85% of the energy lies.
- **Roughness** (`roughness`): `value`, the modulation depth of the envelope between 20 and 150 Hz, critical band by critical band, weighted by energy (the model of Daniel and Weber, simplified; `roughness.py`). It is the buzz of beating partials: 0 for a steady tone or a slow tremolo, about 0.15 for white noise, from 0.3 to 0.5 for a low sawtooth or two detuned oscillators. It is measured only where the band sounds steadily, away from the attacks, which would otherwise look rough. `flatness`, the spectral flatness: 0 a tone, 1 white noise.
- **Attack** (`attack`): `attack_ms`, the median time from 10% to 90% of the peak after every onset, at most 1000 ms; `onsets`, how many sounds start; `onset_times_s` (since version 2), when each starts, in seconds from the start of the render, at most 5000. Onsets are found on the envelope at 5 ms: a rise of at least 9 dB in 20 ms over the loudest point of the 25 ms before, above -60 dBFS (since version 3: against a single 5 ms point, the wave of a kick at 30 Hz passed for new sounds), and the instant is where the rise goes 3 dB above the level before and stays there, so within 5 ms of the true onset; a loud tail can move it by 10. Before the render there is silence: a sound that starts on the first sample is an onset (not in version 1, where the instant also fell up to 20 ms early).
- **Register** (`register`): `pitch_hz`, `pitch_midi` and `pitch_name` (C4 is middle C, MIDI 60), the median pitch of the frames that have one (YIN, from 30 to 2000 Hz); `low_midi` and `high_midi`, the central 80%; `voiced_ratio`, the share of sounding frames with a clear pitch. Below 20% the pitch is `null`: chords and noises do not have a single pitch.
- **Mode** (`mode`): `tonic` and `mode` (major or minor) of the Krumhansl and Kessler key profile closest to the chromagram of the spectral peaks below 2000 Hz, weighted by power, so the high harmonics of a note do not invent chords; `correlation`, how well it fits (below 0.6 no tonic); `clarity`, the gap between the mode found and the other. Below 0.05 the mode is `null`: a single note or an open fifth fit both.
- **Tempo** (`tempo`): `bpm` from the moment if the user declared it (`source` `moment`), otherwise from the rhythm of the notes played on a connected Keyboard (`notes`), otherwise from the onsets in the audio (`audio`), with the autocorrelation of the onsets between 40 and 240 BPM and a preference for tempos near 120, as listeners do when the beat is ambiguous; `onset_rate_hz`, the sounds that start per second.

Rejected: `librosa`. It installs on Python 3.14, but it brings numba, llvmlite, scipy and scikit-learn (hundreds of MB in the image) and compiles on first use. The features needed fit in a few hundred lines of numpy, with units and thresholds written here.

## Measurements over time

A single number for a whole render does not say where a structure sags, nor whether an onset falls on a cue. `backend/app/render/curve.py` cuts a render into segments (seconds, beats or bars) and gives for each `rms_dbfs`, `peak_dbfs`, `centroid_hz` (null if the segment is silent; only the 43 ms frames that lie entirely in the segment, so a neighboring sound does not color it) and `onsets`; it also measures a window by itself, with all the features, as if it were the whole render, keeping the onset times on the render's clock. At most 2400 segments, each of at least 50 ms. `render_patch` ([mcp](mcp.md) #Tools) and the song renders ([songs](songs.md) #The render) use it.

## Reopening a moment's patch

`POST /api/live/open` with `moment_id` (and `open_patch` with `moment_id` for an MCP client) puts the moment's patch in the live patch with a `replace_patch` change, which can be undone like the other openings: untitled, with the moment's title, or its date if it has none. "Save as" makes it a patch of the library.

## Embedding

Every render carries the CLAP embedding of its audio: 512 numbers of length 1, in the same space as the embeddings of descriptions, so the cosine says how well a description fits a sound, or how alike two sounds are. The model is `laion/clap-htsat-unfused` in ONNX, run with onnxruntime; why this one and not others, with the measurements, is in [ARCHITECTURE](../ARCHITECTURE.md) #Key decisions. Code in `backend/app/clap/` (log-mel and encoder), `backend/app/render/embedding.py` (computation on the render and recomputation), `backend/app/moments/search.py` (search).

- **What enters the model.** The saved audio, that is the decoded 16-bit FLAC, with the two channels summed: the embedding computed when the render is born and the one computed again later from the audio are the same vector. The render is already at 48 kHz, CLAP's rate. Up to 10 s the sound is repeated whole as long as it fits, then silence, as in training; beyond that, it is cut into the smallest number of full 10 s windows that cover it, evenly spread (they overlap a little), and the mean of their embeddings is brought back to length 1. There is no random crop as in transformers: the same audio always gives the same vector.
- **When.** In `ensure_render`, right after the render, in the same one-at-a-time worker thread: about 0.2 s for a minute of audio. The model loads on first use (a couple of seconds) and stays in memory, about 700 MB.
- **Without the model.** If the files are missing or do not load, the render is saved all the same with a null embedding, and the log says why and what to do (`make clap`). The backend tries to load it only once: after adding the files it needs a restart. `python -m app.render.cli embed-missing` (in production `make terra-embed-missing`) computes the embedding of the renders that have none or have one from another model, including the mixes of song renders that still have their file.
- **Which model.** Next to the vector is `embedding_model` (`app.clap.EMBEDDING_MODEL`: checkpoint, revision and version of the export). The search compares only vectors of today's model; when the model or the windowing changes, the version goes up and `embed-missing` redoes the old ones.
- **The sound of a moment.** The most recent render that has an embedding of today's model.
- **Language.** CLAP is trained on English captions: on the ten sounds of the trial it finds the right sound for 9 English descriptions out of 10 and for 2 Italian ones out of 10. Descriptions must be written in English: the MCP tools ask the model to, and it translates the user's words.
- **Scale.** The result gives the similarity (1 minus the cosine distance). Between a description and a sound, measured on the sounds of the trial: right pairs lie between 0.2 and 0.7 (mean 0.48), wrong ones around 0.12 (90% below 0.3). What counts is the comparison between values, more than the value by itself.

**The model in development and in production.** The weights are not in git. `make clap` runs `backend/scripts/export_clap.py`, a script with its own dependencies (torch for CPU, transformers, onnx) that runs in an environment of its own: it downloads the checkpoint at the pinned revision, checks the sha256 of every file, exports the two branches to ONNX fp32 and compares the backend's pipeline with transformers on torch before putting the files in `backend/models/clap/` (cosine at least 1 - 1e-5, measured 1 - 1e-7). If the export is already there and matches the code, `make clap` does nothing; `make dev-be` and `make test-backend` call it. In production the same script runs in a stage of the Dockerfile and the image carries only the ONNX files, in a layer apart. The reference embeddings from torch for the tests are in `backend/tests/data/clap_reference.json`: `export_clap.py --reference` rewrites them.

## Search

The search reads only the user's moments, not deleted, with an exact scan: at these volumes it costs a few milliseconds and misses no results ([DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #render). Searching by description needs the model (the text becomes an embedding); for likeness to a moment the vectors in the database are enough. The routes are in `backend/app/moments/search_router.py`, included before the other routes of moments, so that `search` is not read as an id. The page does not use them yet.

## Page API

Under `/api/moments`, with the session cookie and the Origin check: unsafe requests want a JSON body, even `{}` for renders and deletions. Errors carry a `detail` written for the user.

- `GET /api/moments?limit=&before=`: the moments, the most recent first, with the last render (features included) and the last judgment; `next_before` continues the list.
- `POST /api/moments`: saves a moment and renders it in the same transaction, so every moment has audio to listen to. Body: `notes`, optional `duration_s` and `tempo_bpm`, optional `title`; without `patch` it takes the live patch as it is now with its document (with `live_version`, only if it is still at that version: otherwise 409), with `patch` the patch sent, checked like a saved patch, and optional `patch_id`. 201 with the whole moment.
- `GET /api/moments/{id}`: the moment with patch, notes, renders (the most recent first, `current_engine` says whether it is from today's engine) and judgments.
- `PATCH /api/moments/{id}`: `{title}`, `null` removes it.
- `DELETE /api/moments/{id}`: soft delete.
- `POST /api/moments/{id}/render`: the render of today's engine, 201 if made now, 200 if it was there.
- `GET /api/moments/{id}/renders/{render_id}/audio`: the FLAC, with `ETag` (the hash of the samples) and an immutable cache.
- `POST /api/moments/{id}/annotations`: a judgment, `{valence, arousal, words, note, render_id}`, at least one of the first four; without `render_id` the last render applies. The words are cleaned (lowercase, spaces, repetitions).
- `DELETE /api/moments/{id}/annotations/{annotation_id}`: soft delete. Judgments are not edited: a new one is given.
- `GET /api/moments/search?text=&limit=`: the moments whose sound best fits the description (at most 500 characters, in English), the closest first. Every result has the moment as in the list, the compared render, `distance` (cosine, from 0 to 2) and `similarity`; with the results come the model and the scale. 503 without the CLAP model.
- `GET /api/moments/{id}/similar?limit=`: the other moments that sound most like this one, in the same shape. 409 if no render of the moment has an embedding yet.

## Page

- **Recording.** "Record" in the workspace bar (and "Record a moment" in the File menu) turns the audio on if it is off and records the notes played with the computer keyboard or MIDI: a red LED and the elapsed time, then "Stop". Notes count from the first one, the silence before it is not part of the moment; a note still held ends at the stop, a key pressed again while held closes the note and opens another, as the Keyboard does; beyond 60 s or 1000 notes the recording stops or leaves them out, and says so (`frontend/src/features/moments/lib/recorder.ts`). Test notes asked by an MCP client are not recorded.
- **Saving.** At the stop a panel asks for title and duration (proposed: the end of the last note plus 2 s, at least up to the start of the last one) and "Save moment" sends the version of the live patch at the end of the recording (`live_version`): if the patch has changed in the meantime the server answers 409 and the panel asks whether to save today's patch anyway. A patch without a Keyboard shows "Capture" in place of "Record" (always in the File menu too, "Capture a few seconds…"): a moment without notes, of as many seconds as chosen.
- **Library.** "My moments" is in the main menu below "My patches", in pages of 20 ("More moments"), each with a button to listen to it, date, duration, two or three words on its measures and the last judgment, or "to judge". The File menu leads there.
- **Moment** (`/momenti/<id>`): an editable title, the render with a waveform that fills while it plays and a note on what is being heard (the patch from its start, not the live point), the measures in words with the number next to them (the key with its clarity, uncertain below 0.2), "Render again" when the render is from an earlier engine, the judgment and the history of judgments, "Open this moment's patch" and "Delete".
- **Listening.** The FLAC is decoded with an `OfflineAudioContext` (no gesture needed) and plays in the page's AudioContext, the engine's own, which starts if it is off: the click on play is the gesture the browser wants. While the render plays the live engine fades to zero, then comes back: only the moment is heard. One render at a time.
- **Judgment.** A plane with valence across (unpleasant, pleasant) and arousal up (calm, agitated): a click or a drag places the point, the arrows move it (Shift for hundredths), earlier judgments stay as faint points. Words become chips with a comma or Enter; a free note. The judgment carries the `render_id` of the render that was heard; the history, the most recent first, is deleted entry by entry.

## MCP

Four read tools (`patch:read`), described in [mcp](mcp.md) #Tools: `render_patch` renders the live patch with the notes chosen by the model and returns its measures, saving nothing, and with `intent` the CLAP similarity between the render and a description; `list_moments` and `get_moment` read the user's moments with measures and judgments; `search_moments` searches them by description. An MCP client saves neither moments nor judgments: they are the user's gesture.

## Tests

- `engine/tests/identity`: the same moment gives the same hash in Node and in wasmtime, including a burst that fills the engine's queue.
- `backend/tests/test_render_features.py`: the features on signals with a known answer (pitch of a sine, mode of major and minor arpeggios, roughness of beats and sawtooths, attack of a ramp, tempo from the audio, from the notes and declared, silence, clipping).
- `backend/tests/test_render_engine.py`: deterministic render, the backend's hash equal to that of the JavaScript binding, the FLAC that goes back to the samples, the refusal for too many events at the same instant.
- `backend/tests/test_moments.py`: the API on a real Postgres, from saving to the downloaded audio, renders by engine version, judgments, the paged list, ownership and validation.
- `backend/tests/test_mcp_moments.py`: the MCP tools with a read-only token, and `render_patch` measuring like the render of a saved moment.
- `backend/tests/test_clap.py`: the installed model against the embeddings from torch (signals shorter than a window and one of three windows, descriptions alone and in groups), length 1, the windows, "white noise" closer to noise than to the sine and "a pure clean sine tone" the opposite.
- `backend/tests/test_moment_search.py`: the embedding saved with the render and equal to the one computed again from the FLAC, the search by description and by likeness only over the user's moments not deleted (a drone and an arpeggio built with the engine), the backend without the model (moment saved, 503, log), `embed-missing` on renders without an embedding or from another model, `search_moments` and `intent` over MCP. With the real model and no marker: the whole file runs in a few seconds.
- Vitest in `frontend/src/features/moments/lib/`: recording of the notes (times, held and repeated notes, limits), measures in words, judgment plane and chips, waveform.
- `frontend/e2e/moments.spec.ts`: records three notes, saves, finds the moment in the library, listens to it, judges it, deletes a judgment and reopens the patch; and the capture of a patch without a Keyboard. With `PIEZO_SCREENSHOTS=<folder>` it saves an image of every step.

## Manual test

What the tests do not cover: a real MIDI keyboard, an ear on the render, the CLAP model and the memory in the production image. It is done on https://synth.esse.dev after a deploy, with Chrome.

1. **Deploy.** `make terra-logs`: the migrations apply and the backend starts without warnings about the model. After the first renders, `docker stats --no-stream` on the server shows the backend under 2 GB.
2. **Record.** With a MIDI keyboard connected the audio dot is green. "Record", a few phrases with held and repeated notes, "Stop", a title, "Save moment": the moment appears in "My moments".
3. **Listen.** On the moment's page the render sounds like what was played, apart from starting over: timbre, timing of the notes, no clicks or cuts, and the live engine comes back afterwards. The measures in words are plausible (register, key, attack).
4. **Judge.** A point on the plane, two words, a note; after reloading the page the judgment is there, and one can be deleted.
5. **Capture and reopen.** "Capture" on a demo that moves by itself; "Open this moment's patch" opens an untitled patch with the moment's title, and Cmd+Z goes back.
6. **Search.** In the same tab, `https://synth.esse.dev/api/moments/search?text=<description in English>` puts the right moment on top, and `/api/moments/<id>/similar` returns the others.
7. **With Claude Code** (see [mcp](mcp.md) #Connecting a client): ask for a sound described in words. Claude uses `render_patch` with `intent`, reads measures and similarity and corrects; `search_moments` and `list_moments` find the recorded moments, with their judgments.
8. **Missing embeddings.** `make terra-embed-missing` finds no renders to complete.
