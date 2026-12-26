# piezo

**English** · [Italiano](README.it.md)

A modular synth in your browser that your coding agent plays with you. Ask Claude Code for the soundtrack of a video or a loop for a game: it writes original electronic music with real instruments, as long as you say to the sample, with the hits on your cuts. You listen, say what to change, and only that changes.

![A song in piezo: tracks, clips and automation over the bars](docs/images/song.png)

## Listen

Four songs that come with piezo, written as notes for its own voices and rendered by its own engine. No samples, no generated audio.

| Song | What it is |
|------|------------|
| [First light](https://github.com/essedev/piezo/raw/main/docs/audio/first-light.mp3) | A 30-second product teaser: a drop at 8 s, a breath at 20 s, the last hit at 28 s |
| [Undertow](https://github.com/essedev/piezo/raw/main/docs/audio/undertow.mp3) | 48 seconds of tension for a trailer, with the silence before the climax |
| [Second cup](https://github.com/essedev/piezo/raw/main/docs/audio/second-cup.mp3) | A warm loop to put under a voice-over (played twice, find the seam) |
| [Last bus home](https://github.com/essedev/piezo/raw/main/docs/audio/last-bus-home.mp3) | A synthwave loop for a game (played twice) |

Each one is [a readable file](patches/songs) of tracks, notes and curves. Copy one into your library and take it apart.

## Why

A model that generates audio gives you a finished file: if the drop is half a second late, you roll the dice again. A music workstation gives you full control, and asks you to know how to use it.

piezo sits in between. The agent writes a score, not a sound file, and an engine plays it:

- **It lands on the picture.** An exact length in seconds, a tempo fitted to your cuts, and a check of how many milliseconds each hit is off.
- **It can be edited.** "Less bass", "the bell only at the end", "a darker chord at 0:20" change one track and leave the rest as it was.
- **It repeats.** With the same version of the engine a song renders to the same samples every time, and the page runs the very engine that renders it.
- **The agent hears in numbers.** Every render comes back with loudness and energy by band, and the level of each bar when it asks for detail, so it can fix a mix that is dull or all bass before you listen.
- **You can put your hands on it.** Every voice is a patch: put it on the canvas, open it, turn the knobs, move the cables, play it from a MIDI keyboard.

## What is inside

![A patch on the canvas: modules, cables colored by signal, the catalog on the left](docs/images/canvas.webp)

- **A modular synth**: 50 modules on an endless canvas, from oscillators and ladder filters to reverbs, sequencers and chance. Sub-patches, scenes, several voices at once.
- **32 ready voices**: kicks, basses, leads, pads, keys and effects, leveled to sit together, each with a few knobs that matter.
- **Songs**: up to 16 tracks and 5 minutes, automation curves, a limiter and a loudness target. They export as WAV and FLAC, as separate tracks and as seamless loops.
- **Drafts**: when you don't know what you want, the agent proposes two to four different directions and you pick by ear.
- **An MCP server**: everything above, for any client that speaks MCP over Streamable HTTP with OAuth. What the agent does to the open patch appears on the canvas while it happens, and Cmd/Ctrl+Z undoes it; a song can go back to what one of its renders heard.
- **The Studio**: a page for every module and a guide to synthesis from zero, in English and Italian. The agent reads the same pages.

## Install

You need Git, [Docker](https://docs.docker.com/get-docker/) with Compose, and Chrome.

```bash
git clone https://github.com/essedev/piezo.git && cd piezo
docker compose -f compose.selfhost.yml up -d --wait
```

The first start downloads the images. If there are none for your version it builds them from the sources, which takes several minutes and about 7 GB of disk.

Open http://localhost:4696 and create your account, with a password of at least 12 characters: it stays on your computer. Then connect your agent, here Claude Code:

```bash
claude mcp add --scope user --transport http piezo http://localhost:4696/mcp
```

Run `/mcp` inside Claude Code, choose piezo and approve the access in the browser. Settings, updates, backups and a domain of your own are in [Self-hosting](docs/SELF_HOSTING.md).

## Use

Ask for music the way you would brief a person:

> Write the music for a 24-second launch video with piezo. Cuts at 6, 14 and 21 seconds, the logo at 21. Minimal and confident, no melody until the second cut. Render it and give me the WAV.

Then listen in the page and answer in plain words: "the kick is too dry", "more air in the first six seconds". The page has the song too: mute a track, change its notes, then Render under Export audio and download the WAV (24 bit), the FLAC or the separate tracks. Play in the page is a draft: the final loudness and the limiter are in the render.

Or leave the agent out: open a demo, press Start, pull a cable and hear what happens. The computer keyboard plays notes on `A S D F G H J K L`.

## What it is not

- It makes synthetic, instrumental music. There are no vocals, no samples and no audio recording.
- It is not a full music workstation: no plugins, no mixing desk, one tempo per song.
- There is no language model inside: the composer is the agent you connect, and the music is as good as the two of you make it.
- It needs Chrome. Safari has no Web MIDI, and other browsers are not tested.

## Status

piezo is young and made by one person, with coding agents. Songs and patches carry a schema version, and an update migrates them. [Roadmap](docs/ROADMAP.md) and [backlog](docs/BACKLOG.md) say what comes next.

## Development

The audio engine is C++ and [Faust](https://faust.grame.fr/) compiled to a single WebAssembly file, which the page runs in an AudioWorklet and the backend with wasmtime. The page is React and TypeScript, the backend FastAPI on PostgreSQL.

You need Chrome, Docker, Node 24 or later, `pnpm`, `uv`, `faust`, `emscripten`, `cmake` and `clang-format`. On a Mac: `brew install node pnpm uv faust emscripten cmake clang-format`.

```bash
make install
make user-create email=you@example.com name="Your name"
make dev      # http://localhost:4690
make check    # format, lint, types, build and tests
```

The first `make dev` also prepares the CLAP model, which finds sounds by description: about 600 MB once exported, more to download.

- [Architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md) and [database schema](docs/DATABASE_SCHEMA.md)
- [Conventions and glossary](docs/CONVENTIONS.md)
- How things work: [songs](docs/features/songs.md), [MCP server](docs/features/mcp.md), [live session](docs/features/live-session.md), [sub-patches and voices](docs/features/subpatch.md), [scenes](docs/features/scenes.md), [drafts](docs/features/drafts.md), [moments](docs/features/moments.md)

## License

[MIT](LICENSE), the voices and the example songs included. What you make with piezo is yours.

The engine is built with the [Faust libraries](https://github.com/grame-cncm/faustlibraries), and the search by description uses [LAION's CLAP](https://huggingface.co/laion/clap-htsat-unfused). Each part by others keeps its own license, in the [third-party notices](THIRD_PARTY_NOTICES.md).
