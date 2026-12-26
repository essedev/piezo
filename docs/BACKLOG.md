# Backlog

Everything that is not in the ROADMAP, by area and in no order.

## UI and skin

- Definitive skin: three directions explored and a combination proposed in [features/ui-skin.md](features/ui-skin.md)
- The crystal as a display of the sound: it pulses at the frequency, lights up with the volume, its facets follow the harmonics
- The crystal as a display of the emotion: color from valence, rhythm of the pulse from arousal
- Different minerals for different waveforms (quartz for the sine, amethyst for the sawtooth, obsidian for noise)
- The crystal as a WebGL shader fed by the real audio, on the canvas: the shader already exists as a scene of the screensaver (`frontend/src/features/screensaver/lib/shaders.ts`), fed by the analysis of the engine's output
- Screensaver: choosing the scene instead of rotating every 90 seconds
- The library of sounds as a collection of crystals
- A PNG icon of the logo to install piezo as an app, only if a manifest is ever needed: today there are the wordmark and the SVG favicon

## Creating with the LLM

- Call and response: the user plays a phrase, the LLM answers with a variation
- New blocks invented by the LLM on request (a sequencer that jams, an LFO that follows the weather)
- Creative constraints proposed by the LLM (three notes, a single filter, 70 BPM)
- A family tree of sounds: every session starts from a mutation, the user chooses which branches to keep
- Partial control: the user decides which knobs the LLM can touch
- A test case: recreating the moment "the protagonist finds out that everything is a lie" (a slow pad, a filter that opens, an unexpected harmonic change)
- Drafts proposed by the page without a connected agent, with an LLM through OpenRouter inside piezo: today an MCP client composes and piezo stores drafts, commitments and judgments
- On the round's page, a map of likeness (songs already made and drafts projected from the CLAP embeddings, with the novelty threshold) and the closeness of every draft to the written intent: they are in the mock of the [concept](concepts/concept-d-musica.html) and were not built in wave 1

## MCP for agents that make music

From two real uses in November 2026, an agent making the music of a video teaser and one composing a techno track:

- `replace_patch` filling in the defaults of the parameters like `add_module` (today it wants every parameter explicit, and a whole patch of about 3 KB goes in the call); `render_patch`, `render_audio`, `save_patch` and the tracks of songs already do
- A more compact guide in the answers of `render_patch` (about 1.5 KB repeated at every call)
- The CLAP similarity depends a lot on the description: the same sound measures 0.13 as "cinematic impact hit" and 0.31 as "crash cymbal and bass drum hit"; consider suggesting several descriptions, or reporting the best of a few variants
- Songs: tempo changes inside the song, and tracks rendered in parallel on several threads (wasmtime releases the GIL during calls) if long songs become the norm
- Restarting the live patch from zero: a command in the page and an MCP tool that reset clocks, sequencers and envelopes. Today clocks and ramps start when the patch opens or a module is added, and the only way to hear a generative patch from the start is to save it and open it again. The code has half of it: `PiezoEngine.syncPatch` (`engine/bindings/js/piezo_engine.ts`) keeps the state of the modules that stay, so the sound does not restart, and `loadPatch` recreates the engine (`piezo_init`) but is called only when the worklet is built (`frontend/src/audio/engine-worklet.ts`), which has no message to do it again; `engine/src/api.cpp` has no `piezo_reset` and modules have no state reset (only the `reset` inlet of the sequencers, which goes back to the first step). Missing: an export of the engine that resets the state without changing the patch (or `loadPatch` done again on the same worklet), the message in the worklet, the command in the page and the MCP tool
- The agent does not notice that the user changes patch in the page: it finds out from a failed write. A write that succeeds already reports `document` and `version`, but `expected_version` refuses only because the version changed, without saying that the document is another one. The smallest fix: the conflict error (`conflict` in `backend/app/mcp/write_tools.py`) and the result of `render_patch` report `document` too

## Mix balance

After the listening of December 4, 2026 (basses too loud, volumes low) and the measures in [features/songs.md](features/songs.md) #Mix balance. Balancing the teaser drafts with a fixed rule brought the loudness to -12 LUFS and removed some bass, but not the dull sound: every melodic voice of those drafts sits below 500 Hz, and neither the gain nor a filter opened by three octaves brightens it.

- A new round of drafts with the factory voices, which cover the range those drafts lacked, to be judged by ear
- Tuning the thresholds of the warnings (65% of bass, 5% above 500 Hz) with the user's judgments
- The balance measures in `render_patch` too, to choose a voice before putting it in a song

## Songs in the page

After the first version ([features/songs.md](features/songs.md) #The page (P5)):

- Playing from a bar: today a song plays only from the start. Skipping the earlier notes and bringing the parameters to their value is easy; the hard part is the state of the modules that count time by themselves (a Pendulum inside a track would start out of phase with the song). One way: rendering quickly, without sound, up to the chosen point before starting
- Dragging clips and notes on the timeline and in the piano roll, lengthening a note, changing its velocity
- Writing curves, level and scene events by hand (today they are only shown, an agent writes them)
- Judging the render of a hand-written song from the song's page, as for drafts
- The final loudness and the limiter in the song worklet: the example songs play about 7 dB lower in the page than in their render, because `loudness_target` acts only there. The last render of the same version already knows the gain (`mix.master.gain_db`): with it and a limiter in the worklet the page would sound like the file

## Patch structure

- Sub-patches inside sub-patches: patch v4 allows a single level ([features/subpatch.md](features/subpatch.md) #Limits)
- Inside a sub-patch the cable that starts from an Inlet has the audio color even when it carries pitch or gate: the color comes from the generic type `inlet`, not from what the instance receives. The derived signal (that of the instance's jack) must reach the drawing of the cables and of the Inlet's rings
- The glide of a scene in bars when there is a `tempo`, besides seconds; and the bar counted from the birth of the Pendulum in the engine, not from when the page first sees it (after a reload of the page the count starts again)
- A grid of clips launched by scenes, on top of the clips of the timeline and the scenes of the patch

## Emotions

- A judgment that says "I like it" apart from valence: today the taste of a voice (`_taste` in `backend/app/library/voices.py`) counts a positive valence as liking, so a piece that was meant to be dark and came out right lowers the voices it plays
- Measured features mapped to valence and arousal, as [ARCHITECTURE](ARCHITECTURE.md) #Key decisions plans (Emotions without fine-tuning): it was left out of wave 1
- A baseline with the mood models of Essentia (trained on whole songs: on isolated sounds they are often wrong)
- A small personal model trained on the judgments, when there are a few hundred of them
- An LLM with audio input to listen directly to the renders (check which models OpenRouter has)
- Better models than CLAP on a separate machine, with a worker that asks the backend for the renders (outbound HTTPS only, no open ports); CLAP remains the base model computed by the backend, and the embeddings of other models go in a table by render and model instead of the columns of `render` ([features/moments.md](features/moments.md) #Embedding)

## Engine

- The engine in wasmtime plays polyphonic patches in about real time (a pad with reverb: 16.7 s for 19.8 s of audio), a kick 90 times faster: understand where the time goes (copies per voice of the modules after the keyboard, reverbs per voice) before optimizing
- 2-4x oversampling on the nonlinear blocks, if antiderivative anti-aliasing is not enough
- SIMD128 in the WASM build (deterministic, unlike relaxed SIMD) if the load requires it
- The level of every outlet exposed by the worklet: today all cables pulse the same way when the audio is on; with the level only those carrying signal light up, with their amplitude
- Sidechain on the Dam (`engine/modules/compressor.dsp`): an external inlet that drives the compression, for the kick that ducks the other sounds, the basic gesture of techno, which has no direct way today. The Dam detects the level from its own signal (`level` in `process`). To add: the inlet in `piezo_inputs` with its signal (`audio`), normalized to `in` when disconnected, with `piezo_outputs` unchanged; the new jack in the module's Studio page; a check of the footprint (`backend/app/patch/footprint.py`) with `frontend/e2e/footprint.spec.ts`

## Listening to layers

- The LLM does not know what the user is isolating: `get_session` could report mute, solo and "Listen here", so it does not take an intended silence for a mistake in the patch
- On the canvas the module heard with "Listen here" is not marked, and the cables after it keep pulsing even if they do not reach the output
- Separate tracks of a moment: one render per layer, with the same silenced cables (the engine can already do it), to listen to a moment in layers and to deliver stems over MCP

## Backend and accounts

- Distribution of the changes of the live session through Postgres `LISTEN/NOTIFY`, when the backend has to run in several processes: today it distributes them in memory and runs with `--workers 1`. The protocol does not change ([features/live-session.md](features/live-session.md) #Process)
- Passkeys next to email and password for the page's login ([ARCHITECTURE](ARCHITECTURE.md) #Key decisions)
- A sign-up page, if piezo opens to other users: the model is already per user

## Platforms

- A JUCE 8 container with the React UI in a WebView: a native Mac app and an AU/VST3 plugin
- Low latency guitar or microphone input (it needs the native app)
- A loader of Neural Amp Modeler captures for amps and pedals
