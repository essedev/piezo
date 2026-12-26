# Code conventions

Rules specific to this project, for people and agents who write code in it. Why the project is built this way is in [ARCHITECTURE](ARCHITECTURE.md).

## Language

This is a public repository: its prose is in English, whatever language the work is discussed in.

| What | Language |
|------|----------|
| Identifiers, file names, branches, commit messages (Conventional Commits) | English |
| Code comments, docstrings, test names | English |
| `docs/`, `CLAUDE.md`, `.claude/rules/` | English |
| `README.md` | English; `README.it.md` mirrors it in Italian, in the same commit |
| The page, the backend's messages to it and the Studio pages | English and Italian; a new string arrives in both, with `say(en, it)`, or as a `Text` if it is a constant ([ARCHITECTURE](ARCHITECTURE.md) #The page speaks English and Italian, MCP only English) |
| MCP tools and the command line | English only |
| Names of modules, jacks and knobs | Italian in the engine's `piezo_*` declarations, English in `engine/modules/labels.en.json`, in the same commit |
| `docs/concepts/` | Italian: archived mockups, in the language of the page they showed |

`scripts/check-prose.py`, part of `make lint`, finds Italian prose where English is promised. A path that is Italian on purpose goes in `.prose-allow` with its reason.

In every language: no em dash, no emoji, no section sign (a section is cited with `#`, as in `features/songs.md #Mix balance`), no decorative separators in comments. In Italian, real accents, never an apostrophe in their place.

## Glossary

The words of the domain and the one rendering each has. Prose and comments use these and no synonyms; the Italian is what the Italian page shows and what `docs/concepts/` and older commits use.

| English | Italian | What it is |
|---------|---------|------------|
| Patch | Patch | Modules, cables and layout: the JSON document every part of piezo reads and writes |
| Live patch | Patch dal vivo | The patch being edited and played, one per user, shared by pages and MCP clients |
| Module | Modulo | One DSP block on the canvas |
| Cable | Cavo | A connection from an outlet to an inlet or to a knob |
| Jack | Presa | Where a cable plugs in: an inlet or an outlet |
| Inlet, outlet | Ingresso, Uscita | The two kinds of jack; with a capital letter, the two modules that make the jacks of a sub-patch |
| Knob | Manopola | A continuous or stepped parameter of a module |
| Exposed knob | Manopola esposta | A knob on the face of a sub-patch that moves knobs inside it (`macros` in the patch) |
| Sub-patch | Sub-patch | A group of modules closed into one module |
| Definition, instance | Definizione, istanza | The inside of a sub-patch, and a module that uses it |
| Frame | Cornice | A titled area of the canvas behind a group of modules |
| Voice | Voce | A saved patch that can enter another as a sub-patch; also one of the up to 16 signals a cable carries |
| Scene | Scena | Named knob values of a patch, recalled together |
| Glide | Scivolamento | How knobs travel to the values of a recalled scene |
| Layer | Livello | The sound a module brings to a point where sounds are summed |
| Moment | Momento | A patch played with a sequence of notes: what is rendered and judged |
| Judgment | Giudizio | What the user felt: valence, arousal, words, a note (`annotation` in the database) |
| Taste | Gusto | What the judgments add up to |
| Song | Brano | Tracks laid out in beats |
| Track, clip, curve | Traccia, clip, curva | The parts of a song |
| Beat, bar | Battito, battuta | A beat is always a quarter note |
| Draft | Bozza | A song proposed in a round |
| Round | Giro | The drafts proposed together for one intent |
| Commitment | Impegno | What a draft binds itself to, so drafts differ by construction |
| Novelty | Novità | How far a draft sounds from the songs already made <!-- prose-allow --> |
| Studio page | Scheda | The page that explains a module, or a chapter of the guide |
| Wave | Ondata | A group of milestones of December 2026 (wave 1 to wave 3); not the modulated delay module, also called Wave |

Modules have a character name next to the technical one: Crystal (Cristallo) is the oscillator, Prism (Prisma) the low-pass filter, Pendulum (Pendolo) the clock. The English names are in `engine/modules/labels.en.json`, the Italian ones in the `piezo_label` of each module; docs and comments use the English one. Module ids in a patch come from the Italian name (`cristallo-1`).

The codes M1 to M9, G1 to G5, S1 to S5 and P1 to P5 in the docs, comments and tests are the milestones of [CYCLES](CYCLES.md).

## General

- Line length: 100
- File names: kebab-case in the frontend, snake_case in the backend and the engine
- The patch JSON has one schema, versioned: whoever changes it raises `schema_version` and updates engine, frontend and backend in the same commit, with the migration from the previous version in `migratePatch` (`engine/bindings/js/patch.ts`) and `migrate_patch` (`backend/app/patch/schema.py`), the shared cases in `contracts/migrations/`, and an Alembic migration that rewrites the saved patches and the operations of the history. Alembic data migrations import no application code: they copy the transformations they need
- Patch v4 (`engine/bindings/js/patch.ts`): a saved patch carries every parameter of every module, so a default changed in the catalog does not change how old patches sound; the layout (module positions) is a separate section and never enters the sound. The color of a cable is not in the patch: it is the signal of its outlet, from the catalog. A cable that ends on a parameter carries its depth (`amount`), one that ends on an inlet does not; frames are in `layout.frames`, absent when there are none; a module type never uses the same id for a parameter and an inlet (the engine's catalog checks it)
- The demos are JSON files in `patches/demos/`, shared by page and backend: `manifest.json` gives order, title and description, each demo is the patch in `<id>.json` (missing parameters take the default). The first one is the patch of whoever opens piezo for the first time. Whether a demo moves by itself is never written down: it is derived from its modules. A test plays them with the engine and checks that the label tells the truth and that manifest and files match
- Opening a saved patch or a demo, and starting a new one, go through the server (`/api/live/open` and `/api/live/new`, `open_patch` over MCP): a `replace_patch` change that can be undone and switches the document ([live-session](features/live-session.md) #Document). Over unsaved changes the server refuses until the caller says to discard them. The page asks with its unsaved changes dialog (save, discard, cancel) before opening or starting another patch, and that is the only confirmation before a patch change, because it is the only point where the user's work is in no document; even discarded changes come back with an undo. No automatic copies in the library
- Module ids are always `<character name>-<n>` in lowercase ASCII (`cristallo-1`, `cristallo-2`): they do not repeat the technical type and say which instance it is; on the module the subtitle is always "technical type · id". The jargon term ("sample and hold") is in `piezo_jargon` and appears in the Studio page
- Every change to the patch is an operation with its inverse; a new operation arrives with the test that applies it and undoes it back to the starting patch
- Operations have two implementations, `frontend/src/features/patch/lib/operations.ts` and `backend/app/patch/operations.py`, with the same results, the same inverses and the same error messages. `contracts/operations/` keeps them aligned: one JSON file per operation, each case with a starting patch, operations, and the expected patch and inverse, or the expected error; named starting patches are in `contracts/patches/`. The same files run in Vitest (`operations.shared.test.ts`) and in pytest (`test_operations_shared.py`), which also check that the inverse leads back to the starting patch. Expected results are written by hand, never copied from the output of one of the two implementations. A case one side does not honor yet is skipped only there, with the reason
- The patch schema exists in TypeScript (`engine/bindings/js/patch.ts`) and in Pydantic (`backend/app/patch/schema.py`, strict models: no extra fields, no conversions)

## Engine (C++ and Faust)

- C++20, no dependency on a framework (neither JUCE nor Web Audio)
- One Faust block per file in `engine/modules/`, with `declare piezo_label` (character name), `piezo_kind` (technical name), `piezo_jargon` (the jargon term), `piezo_family` and `piezo_behavior` (values in `frontend/src/features/catalog/lib/characteristics.ts`, checked by a test), `piezo_inputs` and `piezo_outputs` (`id=Label:signal`, the signal being `audio`, `control` or `gate`, deduced from what the DSP does; C++ modules declare it in their `ModuleType`) and, if needed, `piezo_columns`. Parameters have an English id, which the LLM sees, and a label in `[label:...]`, which the user sees, preceded by their order (`"[0]attack[label:Attacco]..."`): Faust would otherwise sort them alphabetically, and the panel follows that order
- Stereo where it matters: a module that works on both sides has the inlets `in` and `in_right` and the outlets `left` and `right`, and declares `piezo_normals "in_right=in"`: a disconnected inlet reads the one it names, so a mono sound enters through a single cable
- A mixer declares `piezo_mixes_voices "true"`: the engine sums the voices it receives and runs it once, like the Speaker, so the effects after it are not multiplied per voice
- A module with a random generator has a `seed` parameter: the engine shifts it by itself for every voice after the first (Faust in `faust_module.h`, C++ with `set_voice`), so voices do not repeat each other and a single voice sounds as before
- Every type in the catalog must withstand its extremes: `engine/tests/modules` plays it with a signal in every inlet, with the knobs at default, minimum and maximum, and wants outputs that are finite, within wide limits, and not silent at the default
- Every module, Faust or C++, has its Studio page in both `engine/modules/docs/en/<type>.md` and `docs/it/<type>.md`, and its English names in `engine/modules/labels.en.json`; a fact changes in both pages in the same commit. In each page: title equal to the character name, technical name on the second line, and every control and jack explained in bold. A test checks it
- In the audio path (`process()`): no allocations, locks, exceptions or I/O
- Every parameter has a declared range and default, and is interpolated to avoid clicks
- Bit-exact determinism: the same patch, sequence and seed produce the same samples in the browser and in the backend. Hence:
  - the renders that count (backend, test references) come only from `engine.wasm`, never from a native build
  - no relaxed SIMD and no `-ffast-math`
  - events in absolute time, in samples: notes land on the exact sample, parameter changes at the start of the internal 32-sample block that holds them; a sequence is queued ahead with its times, live events use the current instant
  - parameters interpolated per sample after the change, never as a step
  - the output does not depend on the host's buffer: the engine always works in internal 32-sample blocks, and a feedback path is always one internal block late
  - our own random generator with the seed in the patch, never `std::*_distribution`
  - denormals flushed in the code: WASM does not have the CPU's flush-to-zero
- Tests: offline renders compared with references and property checks (no NaN, levels within limits, aliasing below a threshold); identity tests (`engine/tests/identity`): the same hash with buffers from 1 to 4096 samples, in Node as in wasmtime

## Python backend

- Type hints required, mypy strict
- Laid out by feature in `backend/app/<feature>/` (`models.py`, pure logic, `service.py` for what touches the database); `app/core` for settings and database
- Async/await for all I/O; the engine's offline render runs in a worker, not on the event loop
- Errors: typed exceptions translated into HTTP responses in the router
- At most about 300 lines per file

## React frontend

- Function components, never classes
- Custom hooks in `src/features/<name>/hooks/`, pure logic in `src/features/<name>/lib/`
- State: TanStack Query for the server's, `useState` for the UI's
- The audio thread and the UI talk only through SharedArrayBuffer and worklet messages; no audio logic in components
- Panels are drawn from the block definitions; colors, materials and fonts are in the theme, never in components
- Every knob: value always visible, vertical drag with Shift for fine adjustment, arrow keys, double click for the default
- At most about 200 lines per component
- Explicit `cursor-pointer` on interactive elements
- Every view handles loading, empty, error and success
- A feature the user may not want (a panel, a view, a way of working) is born optional: it goes in `FEATURES` (`src/features/preferences/lib/features.ts`), and when off it disappears from menus, bars, context menus and home instead of staying there grayed out

## Tests

- Backend: pytest, integration on a real database
- Frontend: only for critical components
- E2E: Playwright

## Tidiness

- No dead code, no TODO comments without an entry in the [backlog](BACKLOG.md)
- New code follows the conventions; old code is refactored when its area is touched
