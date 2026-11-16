# piezo

Synth modulare software che si suona nel browser e si co-crea con un LLM: blocchi come hardware da collegare, un motore audio unico e un modello che impara quali emozioni ti danno i suoni.

## Stack

- Motore audio: C++ con blocchi DSP scritti in Faust, compilato in un unico WebAssembly che gira nel browser e nel backend (wasmtime)
- Frontend: React + TypeScript + Vite, AudioWorklet, Web MIDI (solo Chrome)
- Backend: Python, FastAPI, server MCP, LLM via OpenRouter
- DB: PostgreSQL con pgvector

## Setup rapido

Servono Chrome, `faust`, `emscripten`, `uv` e `pnpm` (su Mac: `brew install faust emscripten uv pnpm`).

```bash
make install
make dev      # http://localhost:4690 in Chrome
make check    # format, lint, typecheck, build e test
```

Si suona con la tastiera del computer (A W S E D F T G Y H U J K, Z e X per l'ottava) o con una tastiera MIDI.

## Documentazione

- [Architettura](docs/ARCHITECTURE.md)
- [Schema DB](docs/DATABASE_SCHEMA.md)
- [Convenzioni di codice](docs/CONVENTIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Backlog e idee](docs/BACKLOG.md)
- [Direzioni per la skin della UI](docs/features/ui-skin.md)
