# Cycles

Log of the closed units of work, from the most recent. The codes in brackets (M1 to M9, G1 to G5, S1 to S5, P1 to P5) are the milestones the rest of the docs cite. The decisions are in [ARCHITECTURE](ARCHITECTURE.md) #Key decisions and in [DECISIONS](DECISIONS.md); what is left to do in [ROADMAP](ROADMAP.md) and [BACKLOG](BACKLOG.md).

## Cycle 15: useful to someone who has never seen it

- **Built**: self-hosting with one Compose command and the first account made in the page ([SELF_HOSTING](SELF_HOSTING.md)); 32 factory voices that a track names by id ([features/subpatch.md](features/subpatch.md) #Factory voices); four example songs, in the page, over MCP and in the README ([features/songs.md](features/songs.md) #Example songs); page, Studio and MCP in English next to Italian; the documentation in English, the MIT license and the checks a public repository needs.
- **Built after a proof**: an agent that had never seen piezo scored a 24-second video with cuts at 6, 14 and 21 seconds, over MCP alone: 39 calls, 2 refused, every hit within a millisecond of its cut. What it stumbled on became `set_tracks`, `restore_song`, `space`, cues in seconds with cuts that count, a render that says which tracks start on a cue, a catalog of 19 KB instead of 64 and instructions that start from music.
- **Learned**: measures find what a list of features does not. A bass line with every note alike moved by 10 dB, because two oscillators in unison cancelled each other; the wave of a kick at 30 Hz passed for new sounds and a cue looked missed; playing a song in the page left the open patch sounding when it ended. All three passed the tests of the time, and each has its own now.
- **Decided**: piezo is not a workstation for a musician but an instrument for whoever directs an agent, first of all a developer who needs the music of a video or a loop for a game. It keeps no language model inside.
- **Decided at the end**: the repository is public from December 26, 2026, and there are no releases: whoever installs piezo builds it from the checkout with the same command ([ARCHITECTURE](ARCHITECTURE.md) #Whoever self-hosts piezo builds the same images as production, with a separate Compose file).
- **Proof**: a clone of the public repository, installed, updated and removed by following only the README and [SELF_HOSTING](SELF_HOSTING.md).

## Cycle 14: exporting a finished song

- **Built**: a song's length in seconds (`length_s`), exact for a video; the render started from the song's page and from the drafts; the mix in FLAC and 24-bit WAV, the tracks in a ZIP, the seamless loop. The separate tracks now include gain, balance and level, so that their sum is the mix before final loudness and limiter. A judgment keeps the mix for its owner and lets the public links expire ([features/songs.md](features/songs.md) #Formats and loops).
- **Learned**: a video of 654 frames at 30 fps was losing from 5 to 13 samples, because the client rounded both the beats and the tempo. With the length in seconds mix and tracks last 1,046,400 samples per channel.

## Cycle 13: the mix balance measured by the render

- **Built**: loudness in LUFS, energy in five bands and balance warnings in the report of a song render, for the mix and for every track; `loudness_target`, the final loudness reached before the limiter; MCP instructions that ask to balance a mix before delivering it ([features/songs.md](features/songs.md) #Mix balance).
- **Learned**: the first listening of the drafts, on December 4, 2026, had found basses that covered everything and mixes that were too quiet, and the render did not say so. Balancing copies of those drafts with a written rule fixes the loudness and some of the bass, not the dull sound: it takes other voices, not other gains.
- **Decided**: the final loudness acts after the engine and only on the mix; the page does not apply it, and the render has the last word.

## Cycle 12: wave 3, the comfort of production (P1-P5, M8b)

- **Built**: repeated clips with `loop_beats` (P1); the Crossroads, which splits notes by range, for a drum kit on one track (P2); the level curve of a track and the limiter on the mix (P3); the Rosary, a 16-step sequencer with accent, length and chance (P4); the song in the page, with timeline, piano roll and playback on one engine per track (P5). The conversion from beats to seconds now exists in TypeScript too, with shared cases ([features/songs.md](features/songs.md)).
- **Learned**: the heaviest track of a real song costs 1.2% of real time, sixteen tracks 19.5% (`experiments/song-load/measure.ts`): one engine per track holds the maximum of a song. The page could not load the patches of a song because of an `amount: null` on cables to inlets, which only the TypeScript binding refused: track patches are now written like every other patch.
- **Decided**: the Crossroads is a module and not two parameters of the Keyboard; the Rosary is native C++; level and limiter act after the engine; the page sums the tracks without a limiter; it saves the whole document over the version it read.
- **Proof**: the E2E test `frontend/e2e/songs.spec.ts`, a song written, played and found again after a reload.

## Cycle 11: wave 2, the structure of patches (M9)

- **Built**: sub-patches in patch v4, with definitions copied into the patch and unrolled before the engine (S1); exposed knobs, which move one or more inner parameters (S2) ([features/subpatch.md](features/subpatch.md)); scenes of the patch with a glide in the worklet (S3) and scene events in songs (S4) ([features/scenes.md](features/scenes.md)); the library of voices, with their taste taken from the judgments (S5).
- **Learned**: a real song of six flat tracks, written again with voices and scenes, went from 54 modules to 16 at the top of its tracks and from 32 curve points to 10 scene events. The four tracks without scenes are identical bit for bit, the lead within 0.0 dB per bar, the riser within 1.8 dB.
- **Decided**: definitions as copies and the type `sub:<id>`; the engine does not know sub-patches; the glide is not in the patch; on a knob moved by a curve and a scene, whatever started last is in charge; the taste of a voice is derived, without a table.

## Cycle 10: wave 1, taste (G2-G5 and M1 of the video bridge)

- **Built**: measurements over time, with onset times within 5 ms and a curve per bar (G2, features version 2); songs you can judge, whose judged render is kept and whose mix carries a CLAP embedding (G3); rounds of drafts with declared commitments, chosen in the page (G4); novelty, which discards by itself a draft too close to a song already made (G5); the bridge with a video tool, from the cue sheet to the check of the accents (M1) ([features/drafts.md](features/drafts.md)).
- **Learned**: the diagnosis of December 3, 2026 was that piezo could produce a song but could not choose what to produce. In the proof an MCP client composed a teaser as three drafts on its cues: accents within 13 ms by piezo's measure and within 5 ms by the video tool's, mixes very dark (spectral centroid between 88 and 123 Hz). Without a phase for the beat grid the best tempo missed an accent by 211 ms, with it all three fall within 5 ms.
- **Decided**: taste is built through rounds of drafts composed by an MCP client; one table of judgments; likeness measured audio against audio.

## Cycle 9: listening to layers, features per account and the song without a UI (M8a)

- **Built**: the Layers panel, with mute, solo and "Listen here" derived from the points where the graph sums sounds; the Features dialog, which turns the optional parts of the page on and off per account; parameter changes over time in every render; `render_patch` and `render_audio` on any patch, with a temporary link to a FLAC; the song as a document with tracks, clips and curves, rendered in the background and written over MCP ([features/songs.md](features/songs.md)).
- **Learned**: a difference in noise seen between a server render and a local one could not be reproduced: on twelve parts they match bit for bit. Every render now reports `samples_sha256`, so the comparison no longer goes through the measures.
- **Decided**: isolating layers is a listening state of the page, not of the patch; features live on the account and choices of view in the browser; the song has its own copy of the patch per track and a background render.

## Cycle 8: a screensaver that follows the music

- **Built**: the engine measures its own output (level, bands, onsets, harmony, spectrum) and the immersive view draws it in six WebGL2 scenes after a minute without the mouse.
- **Learned**: a River after a polyphonic Keyboard ran four copies of the mixer and of every effect after it, and played four times as loud: a module can now declare itself a mixing point (`piezo_mixes_voices`). An agent that made the music of a video teaser over MCP listed what was missing to deliver a song: audio out of a render, trials that do not touch the live patch, arrangement, automation. Cycle 9 came from there.
- **Decided**: the music for the screensaver is measured by the engine, not by an analysis in JavaScript; the scene of the patch's constellation was dropped.

## Cycle 7: the complete rack (M6) and generative modules

- **Built**: patch v3, with cables to any parameter and up to 16 voices per cable; thirty new module types besides the seven for generative patches, each with its Studio page; stereo and normalized inlets; the Porthole and the Rainbow, whose picture the engine computes; named frames; a generative demo that uses it all.
- **Learned**: the canvas holds 253 modules and 300 cables at 60 fps with the audio on, without virtualizing the nodes. A second render on the same JavaScript engine was reading freed memory: the binding now renews its views when the engine is created again.
- **Decided**: the depth of a modulation is on the cable, computed once per 32-sample block; polyphony is a copy of the module per voice; frames derive the modules they contain; antiderivative anti-aliasing on the nonlinear blocks, oversampling only if needed.

## Cycle 6: moments, renders and CLAP (M5), and documents

- **Built**: the live patch as an editable document, opened and saved; the main menu, the menu bar and the immersive view; the Studio guide; cables detached by their plug; moments recorded in the page, rendered by the backend with the same `engine.wasm`, measured, listened to and judged; CLAP in ONNX, with search by description over MCP ([features/moments.md](features/moments.md)).
- **Learned**: of three CLAP checkpoints measured on ten sounds, the one made for music had a collapsed text branch in its conversion. The backend with the model takes about 830 MB at rest and 930 at the peak, hence its 2 GB limit.
- **Decided**: a document and not immutable snapshots; a moment is a snapshot of the patch with its render kept in Postgres, one per engine version; `clap-htsat-unfused` in fp32, without torch in production.

## Cycle 5: online, MCP with OAuth (M4) and the color system

- **Built**: https://synth.esse.dev, deployed by GitHub Actions at every push to `main`; the OAuth 2.1 authorization server, with the consent screen and the connected clients; the stateless MCP server, whose writes show and sound in the page at once ([features/mcp.md](features/mcp.md)); the logo, the ribbon cables and the color by signal, with patch v2.
- **Learned**: details the specification takes for granted break real clients: without `none` among the authentication methods a public client ignores the metadata document, without `scope` in the 401 some do not start the login, and a trailing slash in the issuer looks like an attack.
- **Decided**: piezo's own proxy behind the server's shared one; the authorization server written on FastAPI; strict tool arguments; the color on the canvas says the signal and is derived from the catalog.

## Cycle 4: backend online and live session (M3)

- **Built**: the FastAPI backend with Postgres, the operations in Python on the catalog read from the same `engine.wasm`, accounts with closed registration, the live session over WebSocket with undo that survives restarts ([features/live-session.md](features/live-session.md)), the saved patches on the server, the production stack and its local smoke test.
- **Learned**: the cases shared between Vitest and pytest paid off at once: they found a `replace_patch` that in TypeScript accepted any patch.
- **Decided**: changes apply to the current version; one shared undo stack; a session on the server and not a JWT; a single origin in production, with the engine compiled in the images.

## Cycle 3: an instrument to play, and the plan to go online

- **Built**: modules drawn as flat devices with hanging cables, the immersive mode, the modules that play by themselves (Pendulum, Music Box, Die), character names next to the technical ones, the Studio pages, families and behaviors, the first demos.
- **Decided**: modules with a character name and a page that explains them; online with one account per user from the start; the backend owns the patch; the authorization server in the backend.

## Cycle 2: canvas and operations (M2)

- **Built**: patch v1 with the layout apart from the sound; the operations with inverse and author; an engine that accepts changes to the graph while it plays; the canvas derived from the patch.
- **Decided**: a saved patch carries every parameter; the order of computation and of sums follows the rank of the ids and not the history of the changes, so a patch sounds the same in whatever order it was built; the LLM's changes apply at once; polyphony on cables.

## Cycle 1: design and the smallest engine that plays (M1)

- **Built**: the C++20 and Faust engine compiled to `engine.wasm`, its bindings for JavaScript and Python, the identity tests, the page that plays it in an AudioWorklet with the computer keyboard and Web MIDI.
- **Learned**: a native arm64 build diverges from the WASM one from the first sample (around -30 dB on a block with nonlinear feedback), while the same WASM in Node and in wasmtime gives the same hash.
- **Decided**: a single `engine.wasm` for browser and backend; fixed internal blocks of 32 samples, with feedback one block late.
