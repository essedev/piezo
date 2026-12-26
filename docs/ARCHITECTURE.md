# Architecture

## Overview

piezo is a software musical instrument made of blocks, built for creating sounds and music together with an LLM. The user is not necessarily a musician: the LLM brings the theory (harmony, structure, synthesis), the user brings taste and choices. The system collects the user's judgments on the emotions a sound provokes and uses them to understand that user better over time.

Three principles guide the project:

- **Sound you can rely on**: there is a single audio engine, and it sounds identical in the browser and in the backend.
- **Everything is data**: patches, connections, knobs and notes are JSON. That is why an LLM can read and change the instrument the way the UI does.
- **Authorship stays with the user**: the LLM works on the instrument as the user does, but every change it makes is visible, can be undone and stays in the history of who did what. Nothing enters a saved moment, a judgment or the choice of a draft without a gesture of the user in the page; songs and saved patches are created and changed by the LLM when the user asks.

## Components

```
  Browser (Chrome)                             Backend
┌──────────────────────────────┐        ┌────────────────────────────────┐
│ frontend/  React + TS        │        │ backend/  FastAPI              │
│ canvas, modules, cables      │◄──────►│ - accounts, OAuth 2.1          │
│                              │ opera- │ - live session + MCP           │
│ AudioWorklet + engine.wasm   │ tions  │ - offline render (engine.wasm) │
│ (plays in real time)         │        │ - audio measures, embeddings   │
└──────────────────────────────┘        └───────────────┬────────────────┘
                                                        │
  MCP clients (Claude Code, …)                          │
  from any computer ─────── HTTPS + OAuth 2.1 ──► /mcp  │
                                                        │
                                        PostgreSQL + pgvector
```

piezo lives online: page, backend and database are on a server, while the audio runs in the browser of whoever plays, so the server holds only state, MCP and the offline renders. In development the same set runs locally with Docker Compose.

- **Engine** (`engine/`): plain C++ with no framework. It holds the DSP blocks (written in Faust and generated into C++), the modules written by hand in C++ where Faust falls short (`engine/src/native_modules.cpp` for the keyboard and the output, which talk to the outside of the graph, and for the modules that work on steps, groups and bits; `engine/src/display_modules.cpp` for those that compute a picture to look at) and the graph that connects them according to the patch. It renders in fixed internal blocks of 32 samples, whatever the buffer of its host: that is what makes the sound independent of the host. It accepts changes to the graph while it plays, and the modules that stay keep their state; the order of computation and of sums follows the rank of the modules (their ids, sorted), not the history of the changes, so a patch sounds the same in whatever order it was built. It compiles to a single target, WebAssembly with Emscripten: the same `engine.wasm` runs in the browser's AudioWorklet and in the backend through wasmtime.
- **Frontend** (`frontend/`): an unlimited canvas where modules are placed, moved and connected with cables; every panel is drawn from the definition of its block. It handles MIDI and the computer keyboard, and hosts the engine in an AudioWorklet.
- **Backend** (`backend/`): handles accounts and access (the page's login and the OAuth authorization server for MCP); holds the state of the live session and distributes it to browsers and MCP clients; stores patches, moments, songs, renders and judgments; renders patches offline with the same engine; measures audio features and computes embeddings; exposes the tools to the LLM over MCP. It calls no LLM itself yet: the LLM is on the side of the MCP client.
- **Database** (PostgreSQL + pgvector): the personal library of sounds, the judgments, the embeddings for search by similarity, the history of the live session.

## Key decisions

### A web app for Chrome, not a native app (for now)

The heart of the project is the loop with the LLM and the library, which live in Python and in the database; a web UI is quicker to build and integrates better. For synths played over MIDI, Chrome on a Mac holds up in quality and latency.

Rejected: JUCE as the first container. It is needed only for a guitar input, AU/VST3 plugins or an installed app, none of which is a requirement today. The road stays open: JUCE 8 can host the same React UI in a WebView, and the engine is already C++.

### One WASM binary for browser and backend, not a native module

The backend must be able to render a patch without a browser, to measure it and let the LLM correct it, and the sound must be identical in both places or the measures are worthless. WASM has floating point arithmetic defined by its standard, so the same binary gives the same samples wherever it runs. A native module does not, and we measured it: on a block with nonlinear feedback the native arm64 build diverges from the WASM one from the first sample, with an error around -30 dB relative to the signal, even compiled without FMA (the math functions of the two standard libraries differ). The same WASM in Node and in wasmtime gives the same hash, with blocks of 128 and of 512 alike.

The price is a slower render (25 ms for 10 s of audio against about 15 for the native build), irrelevant offline. Rejected: a native module through nanobind.

### The graph of blocks is ours, not Web Audio's

Web Audio connects nodes in packets of 128 samples: modulation and feedback would work poorly and the offline render would not be identical. The whole graph runs inside a single AudioWorklet.

### Modules with character, that explain themselves

Every module has a character name and, next to it, the technical one, so whoever plays also learns the real vocabulary. The Crystal is where the sound begins, like quartz that vibrates when current runs through it: hence the name of the project.

- **Studio pages.** Every module has a page in two languages, `engine/modules/docs/en/<type>.md` and `docs/it/<type>.md` (what it is, how it works, controls, jacks, what to try), shown in the Studio panel and written to be read by the LLM too. Next to them, `guide/` in each language holds the general guide, with its order in `order.json`: it sits in the same folder because page, backend and production images already read the module pages from there, and all the pages link to each other by id.
- **Type ids stay technical** (`osc`, `ladder`): they are the contract of the patches.
- **Two characteristics.** The family (what it does in the sound: time, chance, modulation, sound, timbre, dynamics, space, inputs and outputs) and the behavior (active if it produces something by itself, passive if it acts on what it receives, live if the user plays it). From these the page derives whether a patch moves by itself: when it contains an active module of the time family. On the canvas the family is the color of the module's name, active modules have a lit LED and live ones an LED that lights up while they are played. The type printed under the name ("oscillator") opens its Studio page: the page explains exactly that type, and the panel needs no extra button.
- **Signals.** Every jack declares the signal it carries, or expects if it is an inlet: audio, control (pitch, envelopes, random values) or gate (gates, triggers, clock ticks). The signal follows from what the DSP does, not from the jack's name, and it also helps the LLM connect sensibly; connecting different signals is always allowed, as on a modular.

### Online and with accounts from the start

Today there is one user, but piezo could become an app for others: every piece of data belongs to a user (patches, live session, history, granted access), login is per user (email and password, hashed in the database; passkeys later) and registration is closed, accounts are created with a command. The exception is a self-hosted piezo (`FIRST_ACCOUNT_SETUP`, off by default and in production): as long as no account exists the page offers to create the first one, then never again; a lock on the `user` table until the commit makes two simultaneous requests create only one. Opening registration will mean adding a sign-up page, not redoing the model.

Rejected: a single password in an environment variable, quicker at first and to be rewritten the day there are two users.

The page's session is on the server: an HttpOnly cookie with a random token, of which the database keeps only the hash. Rejected: JWT, which cannot be revoked. Logging out or deactivating a user must really close access.

### MCP on the 2026-07-28 specification, protected with OAuth 2.1

The MCP server lives in the backend, reachable over HTTP from any computer: no process runs on the machine of whoever uses it. It uses the official Python SDK (2.x, `MCPServer`) and the stateless protocol of the new specification. The backend is also the authorization server: authorization code with PKCE, client registration through Client ID Metadata Documents and, for compatibility, dynamic registration (deprecated by the specification), metadata of the authorization server (RFC 8414) and of the protected resource (RFC 9728), tokens bound to this resource (RFC 8707), `iss` in the responses (RFC 9207), refresh tokens. Two permissions: reading and changing the patch. Access goes through the page's login and a consent screen; connected clients are listed and revoked in the UI.

Rejected: an external identity provider. Less code, but a dependency and a cost for an app with one user. Details in [features/mcp.md](features/mcp.md).

### DSP blocks in Faust

Faust's standard library covers alias-free oscillators, ladder filters, envelopes, delays and reverbs; a block takes a few dozen lines and becomes C++. The licenses of the individual library modules must be checked when choosing a block.

### The patch JSON is the only contract

Engine, frontend, backend and LLM read and write the same format, versioned with `schema_version`. A new version brings the function that upgrades patches of the previous one, in TypeScript and in Python with the same cases, applied to every patch that comes from outside (imported files, copies left in the browser, saved patches, operations of the history), and an Alembic migration that rewrites the data already stored. Version 2 removes the cable colors from `layout`; 3 brings cables to parameters and the voices of the Keyboard; 4 brings sub-patches and module names ([features/subpatch.md](features/subpatch.md)).

### Colors on the canvas say which signal flows in the cable

A cable has the color of the signal of its outlet: yellow for audio, light blue for control, pink for gate, with a legend next to the minimap; the ring of every jack has the same color, so you can see where a gate goes before connecting it. Panels are all graphite and the family stays in the color of the name, at low saturation; the orange accent belongs only to LEDs, knobs and selection. A color has a single meaning: before, the panel told the family and the cable an index chosen by the user from the same hues, and the eye tied together things that had nothing to do with each other. Color is no longer a choice of the user and is not in the patch: it is derived from the catalog.

Rejected, among the variants in `docs/concepts/concept-b-colori.html`: index colors on neutral panels (the color would say nothing), the color of the source's family (it says where the signal comes from, not what it carries, which is what matters while connecting), a single cold hue at several lightnesses, and panels light as paper (a theme change only, but families read worse and light surfaces tire the eye in long sessions).

### Unlimited canvas, data-driven UI, separate skin

The canvas uses React Flow (pan, zoom, drag, connections). Every module is drawn as a flat device, as wide in units as a hardware module, with knobs and a strip of jacks. Cables are simulated ropes (Verlet), drawn as a two-wire ribbon with a mini plug, hanging over the modules as on a real rack; the simulation runs only while a cable moves.

After login you land on the main menu (the open patch, which can be played right there, the saved patches, the moments, the songs, the drafts, the demos), then on the workspace, with a classic menu bar. Two modes over the same scene: classic, with menu bar and palette, and immersive, filling the window (never the browser's full screen) with modules and cables only: the bar comes down when the pointer reaches the top edge, minimap and legend appear in the bottom right corner, "?" shows everything with its shortcuts. The right button on the canvas opens a menu of the page for a module, a cable or empty space, built on the same operations.

Every block declares its controls (knobs, switches, jacks) and their layout; the UI draws them from there, and the style is a theme of its own. The definitive skin ([features/ui-skin.md](features/ui-skin.md)) can thus come later without touching the rest.

### The page speaks English and Italian, MCP only English

Every text the page shows exists in both languages, side by side where it is used: `say(en, it)` at the moment of showing it, a `Text` pair for a constant read later (`engine/bindings/js/locale.ts`, `backend/app/core/locale.py`). A missing translation is thus a type error, and whoever changes a sentence sees the other one. The page starts in Italian if the browser prefers it, in English otherwise; a choice made at the login or in View > Features stays with the browser and with the account (`preferences.language`).

The page tells the backend its language with the `X-Piezo-Language` header and with a `language` message on the live socket; without them the browser's `Accept-Language` decides. MCP clients always get English: a model reads it best, and answers the user in theirs. What is stored (why a render failed, why a draft was discarded) is stored in English and translated when read.

Module ids keep coming from the Italian name (`cristallo-1`): changing them would break every saved patch, and the order of the calculations follows them. Rejected: a library of translations with keys and files per language, which for two languages adds a step between a sentence and the place where it is read.

### Emotions without fine-tuning

The LLM reasons on three levels: measured audio features (brightness, roughness, attack, register, mode, tempo) mapped to valence and arousal; text-audio embeddings (CLAP) to search by description and measure the distance from the intent; the user's judgments retrieved as examples. A personal model trained on the judgments comes only when there are enough of them. Of the three, the mapping of features to valence and arousal is still open work ([BACKLOG](BACKLOG.md) #Emotions).

### CLAP is `laion/clap-htsat-unfused`, exported to ONNX, with no torch in the backend

One space for audio and text is needed, to search moments by description and measure how close a render is to an intent. The model was chosen by measuring on ten sounds (seven renders of the engine, among them a drone, a slow pad, an acid bass and a plucked arpeggio, and three signals: white noise, a sine, a kick), each with a description:

- `clap-htsat-unfused` (153 million parameters, Apache-2.0 weights) ranks the right sound first for 9 descriptions out of 10;
- `larger_clap_general` (194 million) for 8;
- `larger_clap_music`, the natural candidate for music, has its text branch collapsed in the Hugging Face conversion (cosine 0.999 between any two texts, the same with transformers 4.57 and 5.23) and tells nothing apart.

The same model exported to ONNX fp32 and run with onnxruntime, with the log-mel ported to numpy, gives the embeddings of transformers on torch with a cosine of 1 - 1e-7 (largest deviation 1.3e-6); the check runs at every export and in the tests.

Rejected:

- torch in production: with the same weights (620 MB) it adds 1.2 GB of packages to the image against about 120 MB of onnxruntime and tokenizers, and uses more memory;
- quantization: int8 preserves the audio (cosine 0.998) but ruins the text (0.95 to 0.97); fp16 is faithful (0.99999) but on amd64 onnxruntime converts the weights back to fp32 on load, so it saves no RAM and gives different numbers from one architecture to another;
- the model on a volume: a download at startup, and a model that may not match the code that uses it.

Measured on Linux, with both branches loaded: about 700 MB more RAM at rest with onnxruntime's prepacking and arena off (about 900 with the defaults), a minute of audio in 0.2 s on a Mac with two threads and in 0.4 s in an arm64 container with four, a description in 10-20 ms. The production backend has a limit of 2 GB for it. The weights are not in git: `backend/scripts/export_clap.py` downloads the checkpoint at a pinned revision, checks the sha256 of every file, exports and compares with torch before installing; `make clap` runs it in development and a stage of the Dockerfile in production, so the image carries the model in a layer of its own.

Audio is already at 48 kHz, CLAP's rate: no resampling. CLAP is trained on English captions and in Italian finds the right sound 2 times out of 10: descriptions are written in English, and the MCP tools tell the model so. Details in [features/moments.md](features/moments.md) #Embedding.

### A song is a document of its own, with a copy of the patch per track, and its render is background work

A song holds tracks in beats at a tempo, each with its own whole patch like a moment (a saved patch gets overwritten, a song must sound as it was written), gain, pan, note clips and automation curves. Every track is rendered as a moment as long as the song, with the curves turned into parameter changes in the engine's queue, and the backend sums the tracks with a balance, so a track at 0 dB and pan 0 reaches the mix intact. The engine in wasmtime plays polyphonic patches in about real time, so the render of a song takes minutes: it becomes a job of the process with its state in Postgres, followed by the MCP client through short requests, and the files come out of temporary links that expire in a day, because they can be made again bit for bit from the document.

Rejected: moments created over MCP as the basis of an arrangement (a moment is a snapshot to judge, limited to a minute and without tracks), and a synchronous render (clients' calls time out before the minutes a song takes). Details in [features/songs.md](features/songs.md).

### In a song a scene is an event on a track, and a knob belongs to whatever started last

The character of a track used to change with one hand-written curve per knob. A scene event (`{beat, scene, morph_beats}`) recalls a scene of the track's patch with the same glide as the page, in beats, and stepped parameters change on the next bar of the song's grid. Curves and events coexist: on a knob moved by both, the curve segment or event that started last is in charge, a glide that interrupts another starts from the value reached, and at the same instant the scene wins. As with a hand on the knob, the last gesture rules, and a curve and a scene on the same knob are not an error to refuse: a rise can be written by hand inside a scene. Details in [features/scenes.md](features/scenes.md) #Songs (S4).

### Level, final loudness and limiter act after the engine

A track that enters or leaves, a mix that must not clip and a mix brought to the loudness of released music are gestures of mixing, not of the patch's sound: a track's level curve (in dB over the gain, with the bottom as silence), the song's final loudness (in LUFS, before the limiter, which is always on when there is a target) and the limiter are applied to the samples the engine has already played, like gain and balance. Separate tracks include gain, balance and level in float32, so that their sum rebuilds the mix before final loudness and limiter. The mix's measures, FLAC, WAV and embedding come after the limiter, because that is what people hear. Details in [features/songs.md](features/songs.md) #Mix (P3) and #Mix balance.

### In the page a song plays with one engine per track, in a separate worklet, and the render has the last word on peaks

Every track has its own `engine.wasm` with its unrolled patch, fed block by block with the same events as the backend (the conversion from beats to seconds exists in TypeScript and in Python with shared cases), so every track sounds as in the render, sample by sample; a test checks it on every shared case. We measured the cost first: the heaviest track of a real song takes 1.2% of real time, sixteen tracks, the maximum of a song, 19.5%. The worklet is separate from the live patch's, which fades while the song plays and comes back when it ends or stops.

Tracks are summed in the worklet by gain, balance and level steps: the same multiplications and additions as the backend, not sound processing. The limiter is not there, nor is the final loudness: it would be DSP in JavaScript, or a second limiter in the engine to keep equal to the backend's. For peaks and loudness the render has the last word, and if the difference turns out to be audible the limiter moves into the worklet ([BACKLOG](BACKLOG.md) #Songs in the page).

Rejected: mixing inside the engine, planned with the first version of songs. The engine hosts one patch at a time, and a weighted sum does not need it. Details in [features/songs.md](features/songs.md) #The page (P5).

### The page saves the whole song over the version it read

The page edits a song by hand while an agent may be changing it over MCP. Every edit is a pure function on the document, and the whole document is saved with `expected_version`, one save after the other, each over the version of the previous one; if the song changed in the meantime, saving stops and the page offers to reload. With nothing of its own to save, the page loads the newer version by itself. It is the same model as the MCP song tools, which replace whole parts of the document and have neither undo nor history.

Rejected: operations with an inverse on songs, as for the live patch. That is a second layer of operations in TypeScript and in Python, with its own shared cases, for a document that has no undo and no history and where a conflict with an agent is solved by reloading. Details in [features/songs.md](features/songs.md) #Page API.

### The Crossroads is a module, not two new parameters of the Keyboard

For a drum kit on a single track, each drum must hear only its own note. The Crossroads sits between the Keyboard and a voice and lets through only the notes of a range, each voice of a polyphonic cable on its own.

Rejected: a note range on the Keyboard. Two new parameters would have made saved patches invalid, since they carry every parameter, and required a patch v5 with its migrations; a new module does not change the schema.

### The Rosary is written in C++, like the other step modules

The 16-step sequencer holds note, on/off, accent, length and chance for every step, measures the period of the clock for the length and draws the chance with a seeded generator, the same in the page and in the renders. Like the Music Box, the Loom and the Memory it is one of the engine's native modules, where steps, indices and state are written directly. Rejected: Faust, where the same state becomes recursive signals and tables. Determinism does not change: it is the same `engine.wasm`.

### Taste is built through rounds of drafts, chosen by the user

A first song asked of an agent comes out with the average taste of the model; what unblocked it was putting three drafts in front of the user, each committed to a genre. For new music the agent opens a round and proposes several drafts, each with different declared commitments, so they diverge by construction and not by temperature; piezo renders them, discards by itself those too close, audio against audio, to the songs already made, and the user chooses and judges. The judgment of a song lives in the same library as that of a moment. A connected MCP client does the composing.

Rejected: an LLM inside piezo from the start (OpenRouter), needed only when the page has to propose drafts by itself, and a single song per request. Details in [features/drafts.md](features/drafts.md).

### The taste of a voice comes from the judgments, without a table of its own

A voice is a saved patch that can enter another one as a sub-patch (at least one Outlet, no sub-patch inside): it has no type of its own, the shape of the patch says so. By itself it cannot be judged, because it has no notes and an Inlet alone makes no sound: its judgments are those of the moments and song renders that used it, through the link to the source patch that copied definitions already carry, and the agent composes first with the voices that were liked.

Rejected: a table of voice judgments. It would have asked the user for one more gesture about something already heard and judged, and made a second place to keep aligned with the judgments of moments and songs. Details in [features/subpatch.md](features/subpatch.md) #Voice library (S5).

### What gets judged is the moment, not the isolated sound

A timbre alone conveys little; emotion comes from patch, sequence and harmony together. The unit that is heard, rendered and judged is the *moment*.

### A moment is a snapshot, and its render is kept

A saved moment holds the whole patch as it was, not a reference to the document: the live patch moves on and may never be saved, and a document gets overwritten; the source document stays as an optional link. It is saved only from the page, by a gesture of the user, and rendered in the same transaction: every moment has the audio the user will judge. There is one render per moment and engine version (the hash of `engine.wasm`): with the same engine it is not made again, with a new engine one more is added and the old one stays, because the judgment is about the audio that was heard. The rule that turns notes in seconds into engine events is in the two bindings, checked by an identity test, so the backend's render is the sound of the page.

The audio is in Postgres as 16-bit FLAC, in a table apart from the measures: the nightly database backup covers it without new volumes, and at this scale (one user, moments of seconds) a database handles a few GB well. The features are written in numpy, with units and thresholds documented in [features/moments.md](features/moments.md).

Rejected:

- files on a volume: a second backup to declare, and rows and files that can diverge;
- object storage: one more service for an app with one user. If volumes grow, the audio moves there by changing only `render_audio`;
- not keeping the audio and making it again from the patch: with a new engine the sound changes, and the judgment would be left without its audio;
- `librosa`, which brings numba, scipy and scikit-learn into the image and compiles on first use.

### One layer of operations for UI and LLM

Every change to the patch is an operation described as data (add, remove or move a module, connect, disconnect, set a parameter or a cable's depth, create, change or remove a frame, replace the patch, and so on) with its author. UI and MCP use the same operations; undo and redo, the history of who did what and the synchronization between browser and backend all come from there.

### The LLM works over MCP on the live session

The MCP tools are a thin wrapper over the operations, plus reading the catalog and the state. The backend holds the patch of the session; browsers and MCP clients send operations and get the updates, so an MCP client moves the blocks the user is looking at. The LLM's changes apply at once, because they can be undone and stay in the history.

Rejected: proposals to accept one by one, which slow down exactly the co-creation.

### The backend owns the patch, operations exist in TypeScript and in Python

The backend applies every operation, holds the current version of the patch, the history with its authors, undo and redo, and broadcasts every change to the clients. The browser applies its own operations at once, so as not to keep the player waiting, and sends them to the backend; the backend applies them to the current patch, even if it has changed in the meantime, and refuses them only if they are not valid there; the browser reapplies the ones still pending on top of every confirmed change (details in [features/live-session.md](features/live-session.md)). An MCP client can thus work with no page open. The two implementations are kept aligned by shared test cases, the same JSON files run in Vitest and in pytest.

Rejected: the browser as the owner, with the backend as a simple bridge. A single implementation, but MCP would not work without piezo open.

### The live patch edits a document

A patch saved in the library is an editable document: the live patch opens one (or is untitled), saving overwrites its graph, saving under a new name creates a child of the open one, so the genealogy stays in `parent_id`. Opening a document or a demo is a `replace_patch` change like the others, which can be undone and stays in the history; the server knows whether there are unsaved changes (the version differs from the last saved one) and tells page and MCP, and the page asks to save before leaving them. It is the model users know from every editor, and the same for the LLM: open, edit, save.

Rejected: immutable snapshots (every save a new row that never changes, with an automatic copy before loading a template). The library filled up with nearly identical copies, none of them was "the" patch being worked on, and the LLM had no document to reopen and save. Fine-grained history stays in the live patch's history; that of saved versions, if it is ever needed, will be a table of document revisions.

### The LLM says why, and knows what is going on in the room

Every MCP write carries a short note, in the user's language, that the page shows with the change: whoever plays sees what changed and why, without reading the conversation. The page tells the server whether its audio is on and which notes are held, and the LLM reads it (`get_session`) instead of asking. Before asking the user to listen, a static check of the patch (`check_patch`) finds the mistakes that show without playing, and the offline render (`render_patch`) plays the patch with the same engine and returns its measures: the LLM hears in numbers, the user remains the only one who really listens. The size of modules on the canvas is computed in a single place in the backend, checked against the page by an E2E test, so the LLM places and arranges modules without covering others.

### Polyphony on cables

A cable carries up to 16 voices and every module processes all those it receives, as in VCV Rack; the Keyboard decides how many voices to use with a parameter. The patch does not change shape with polyphony and modules do not know they are polyphonic. Rejected: explicitly duplicating a section of the graph per voice, which adds a concept to the patch and to the LLM.

The engine gives every module as many copies as the voices of the widest cable it receives, decided at every commit, through cycles too; a one-voice signal reaches all of them, a polyphonic one only its own. The Keyboard allocates its own voices (parameter `voices`, one per note, the one free for longest, or the oldest stolen) and the Speaker sums them before volume and limit, so clipping shows on the sum. So does a module that declares itself a mixing point (the River, with `piezo_mixes_voices`): after it the sound is back to one voice, and the effects that follow run once instead of once per voice. Changing the voices rebuilds the graph in the audio thread, like a structural change. A module with a random generator mixes the number of the copy into its seed, so voices do not repeat each other; with one voice the seed is unchanged, and patches from before polyphony sound the same bit for bit.

### Named frames for large patches

A frame is an area of the canvas with a title, drawn behind the modules, and it is in the layout (`layout.frames`): it does not touch the sound. It keeps no list of the modules it contains: it derives them on the spot, they are those with their top left corner inside the frame, so moving a module in or out is not an extra operation and there is no state to keep aligned. Dragging it by its title takes those modules along, in a single undo step (`set_frame` plus the `move_module`s); deleting it leaves the modules where they are.

Rejected: React Flow's sub-flows (modules as children of the frame, relative positions). Every operation on positions would have to convert coordinates, and a module would have two ways of being moved. Canvas performance was measured with 253 modules and 300 cables, audio on: 60 fps while panning, zooming and dragging, page ready in 1.6 s, without virtualizing the nodes.

### Every parameter can be modulated with a cable, the depth is on the cable

Like Bitwig's rings: a cable can end on a parameter instead of an inlet (`to.port` is the parameter's id, which the catalog keeps distinct from the inlets'), with an `amount` from -1 to 1 in knob travel per unit of signal (on a logarithmic knob the travel is in octaves). The engine adds the cables to the knob's value once per 32-sample block, reading the first sample of the source's block, and the parameter is interpolated like any other: enough for LFOs, slow envelopes and random values, not for audio rate modulation, which stays on dedicated jacks like the `cutoff_cv` of the Prism and the pitch of the oscillators. Changing the depth does not rebuild the graph (`set_amount`), so it can be dragged while the patch plays. On the canvas every knob has a jack that appears when a cable reaches it or could, the knob shows with a ring how far the cables move it, and the depth is dragged on a label next to the plug.

Rejected: CV inlets declared by hand on every module (busier panels, and only the parameters picked by the module's author move) and a mandatory attenuator between source and parameter (one more module for every modulation).

### Sub-patches as definitions copied into the patch, instances of type `sub:<id>`

One real patch had 30 modules just to count time: a group of modules had to be closed into one module, with its jacks and a few exposed knobs. The definition is a copy inside the patch with the link to the saved source patch, never read to play: as with the tracks of songs, a patch always sounds as it was written, and refreshing from the library is an explicit gesture. The instance names the definition in its type (`sub:<id>`) and has the shape of any other module: everything that reads a module through its type goes through a catalog of the patch, the engine's plus one entry per definition. One level only: sub-patches do not nest.

Rejected: a reference to the saved patch, with which changing a voice in the library would also change finished songs, and a generic type `subpatch` with a `definition` field, which would have given a separate branch to everything that reads the type. Details in [features/subpatch.md](features/subpatch.md).

### The engine does not know sub-patches: page and backend unroll them, with the same numbers

Before the engine, a patch with sub-patches becomes ordinary modules and cables: the inner modules take stable ids `<instance>/<module>`, so synchronization preserves the state of modules that do not change and the sound does not restart, and the cables that cross Inlets and Outlets are joined. Unrolling exists in TypeScript and in Python with shared cases, like the operations, and must give the engine the same numbers in both places, or the backend's render would no longer be identical bit for bit to the browser's: the logarithm and the exponential with which an exposed knob moves its targets are written with the four basic operations only, in the same order, because the math libraries of JavaScript and Python may differ in the last digit.

Rejected: an engine that knows about sub-patches. C++, bindings and identity tests to change for a structure that is resolved earlier. Details in [features/subpatch.md](features/subpatch.md) #Unrolling.

### A scene brings the patch to its values, the glide is not in the patch

Within one world of sound a single patch is used, with scenes: named knob values (with sub-patches, the exposed ones), recalled in one undo step. The recall brings the patch to the target values and `morph_s` only tells whoever plays how to get there: the patch after a recall is the same with any time, so undo, history and saves do not depend on the glide, which does not become a trail of changes on the live channel. The worklet performs the glide as parameter events, in 10 ms steps computed by a function shared with the backend, with no DSP in JavaScript; stepped parameters (a scale, a waveform) change on the first beat of the next bar of the Pendulum chosen as `tempo`. Undoing a recall goes back to the previous values at once, without gliding. Details in [features/scenes.md](features/scenes.md).

### LLMs through OpenRouter

When piezo calls an LLM by itself, it goes through a multi-model gateway; models are chosen at that point from the catalog, including those with audio input. Nothing calls it today.

### Whoever self-hosts piezo uses the same images as production, with a separate Compose file

`compose.selfhost.yml` starts Postgres, migrations, backend and proxy on a localhost port, over HTTP: localhost is a secure context, so the audio works without a certificate. The database password is generated by the first start in a volume only the containers read, because on Linux every user of the computer can reach a container's address and a password written in the file would protect nothing. The default backend image is `slim`, without the 620 MB of CLAP (`BACKEND_VARIANT` in the Dockerfile, which in production stays `clap`); the page says that search by description is off.

The images come out of `.github/workflows/release.yml` at every `v*` tag, for amd64 and arm64, in a GHCR repository of their own (`piezo-selfhost`): in the production one `latest` is amd64 only and changes at every push to `main`. The stages whose result does not depend on the processor (engine, page, CLAP) run once on the platform of the builder, so both architectures have the same `engine.wasm`. Details in [SELF_HOSTING.md](SELF_HOSTING.md).

### In production a single origin behind Caddy, with the engine compiled in the images

piezo's proxy (Caddy, in the `-proxy` image) serves the page with COOP and COEP and passes API, WebSocket, MCP and OAuth to the backend: one origin, like Vite's proxy in development. It runs on the production server behind the server's shared proxy, which owns TLS, Cloudflare and the origin header and reaches it over HTTP on the Docker network `web`: headers and route table stay in a single place, in this repository, versioned with the code. Rejected: piezo's routes in the shared proxy, which cannot serve the page's files and would split the table over two repositories.

The client the backend sees (logs, limit on login attempts) is decided by piezo's proxy from `CF-Connecting-IP`, which Cloudflare rewrites at every request and the shared proxy lets through only from our zone; not from `X-Forwarded-For`, which Cloudflare extends starting from what the visitor sends. The deploy recreates the containers: the live session lives in the memory of a single process, and two copies cannot serve together.

`engine.wasm` is compiled in a single stage of the Dockerfile (`deploy/`), with Emscripten and Faust at the same versions as development, and goes from there both into the page and into the backend image. Rejected: a file compiled on a developer's machine and handed to the images, which ties the deploy to locally installed tools. Faust compiled on Linux gives the ladder filter a C++ with the registers in another order, and so an `engine.wasm` with different bytes from the one built on a Mac, but the same sound on the scenario of the identity tests: the constraint that matters is that page and backend use the same file, and `make prod-smoke` checks it.

## Creation loop

1. The user describes an intention or plays something.
2. The LLM proposes a patch or a change, starting from the closest examples in the user's library.
3. The backend renders it and measures features and embedding.
4. If the result is far from the intent, the LLM corrects it and goes back to step 3.
5. The user listens, turns the knobs, saves and judges. The library grows.

For a song the loop goes through a round of drafts: the agent proposes several songs with different commitments, piezo measures them over time and discards those too similar to what was already made, the user chooses one and judges it, and at the next round the agent reads the judgments and the past songs ([features/drafts.md](features/drafts.md) #The loop).

## Audio in the browser

- The AudioContext is created at 48 kHz with `latencyHint: "interactive"`; latency is measured with `baseLatency + outputLatency` and shown in the UI.
- No memory is allocated in the audio thread: no garbage collector, no clicks.
- The page's thread compiles `engine.wasm` and passes it to the worklet, which instantiates it synchronously through the JS binding (`engine/bindings/js`).
- Structural changes (modules and cables) reach the worklet as a message with a generation number. Notes and parameters go through a lock-free queue in a SharedArrayBuffer; a parameter addresses its module by position in the patch of a generation, and the worklet holds it back until it has that patch. The worklet answers with levels and error counters on a second shared buffer. SharedArrayBuffer requires the COOP/COEP headers from the server.
- The modules to look at (the Porthole, an oscilloscope, and the Rainbow, a spectrum) compute their picture in the engine, FFT included: the worklet copies it after every render into a SharedArrayBuffer, one slot per module in patch order, and the page draws it at every frame. No analysis in JavaScript, and the backend can read the same picture.
- The screensaver of the immersive view (off by default, turned on from the view menu) starts after a minute without the mouse if audio is playing, and closes with the mouse, a click or Esc; not with notes, because the scene follows them. The engine measures the music on its own output (`engine/src/analysis.h`: level, 32 bands, onsets, centroid, harmony on the circle of fifths from interpolated peaks, fine spectrum, last samples of both sides), only while the screensaver is visible, and the worklet copies it into a SharedArrayBuffer; the page smooths it for the eye and draws it with six WebGL2 scenes rotating every 90 seconds, in a chunk of code loaded only then. The scenes come from the concept `docs/concepts/concept-c-salvaschermo.html`; the constellation of the patch (B) was dropped. Rejected: an analysis in JavaScript with an AnalyserNode, which would duplicate for a single corner of the page an analysis the engine can already do (the FFT is the Rainbow's).
- Isolating layers while the patch plays is a listening state of the page, not of the patch: no operations, no history, no `schema_version`, and renders (moments included) always play the whole patch. A layer is the sound a module brings to a point where several sounds are summed (a River, the Speaker, an inlet with several cables): the page derives them from the graph (`frontend/src/features/layers/lib/layers.ts`), nested as they are mixed, and names them after the frame that contains them or the module the sound starts from. Mute and solo become silenced cables in the engine (`set_muted`: the cable reads silence from the next commit and its destination still sees it connected, so nothing else changes); listening at a single point sends one audio jack to the output instead of the Speakers (`set_probe`), even where there is no sum. Rejected: one layer per Speaker, which would have forced patches to be laid out in strands, while the summing points are already there in any patch with several voices. The limit is physical: once two sounds have entered the same module (two oscillators in one filter) the output is a single signal, and they can be told apart only by listening upstream.
- The optional features of the page (the list is `FEATURES` in `frontend/src/features/preferences/lib/features.ts`) are turned on and off from a dialog in the view menu; a feature that is off disappears from menus, bars and home. The choice belongs to the account and is on the server (`user.preferences`), so it holds on every browser; the page keeps the list and the defaults and the server stores only what the user changed, so a new feature needs no migration. The preferences are saved whole, so a change made before they are loaded waits for them. Rejected: the localStorage that minimap and screensaver use to say whether to show them now. Those are choices of view, these are about what exists.
- Against the aliasing of nonlinear blocks (the Origami, the Furnace, the Ember) there is first-order antiderivative anti-aliasing (ADAA), which costs little and stays deterministic; 2-4x oversampling is in the [BACKLOG](BACKLOG.md), if a block ever needs it.
- Web MIDI, SharedArrayBuffer audio and their latency are tested on Chrome only: it is the supported browser.

## Boundaries

- The **engine** knows no UI, network or database: it receives a patch and events, and produces samples.
- The **frontend** does no DSP in JavaScript: all sound goes through the engine.
- The **backend** is not in the real-time audio path: it renders offline and works on data.
- The **LLM** changes the live patch only with the operations, like the UI; it does not save moments, does not judge and does not choose among drafts, which remain gestures of the user in the page (it can discard a draft, and the user can choose it all the same); it creates and changes songs and saved patches when the user asks, without touching the live patch.
