# piezo

Synth modulare software che si suona nel browser e si co-crea con un LLM: blocchi come hardware da collegare, un motore audio unico e un modello che impara quali emozioni ti danno i suoni.

## Stack

- Motore audio: C++ con blocchi DSP scritti in Faust, compilato in un unico WebAssembly che gira nel browser e nel backend (wasmtime)
- Frontend: React + TypeScript + Vite, AudioWorklet, Web MIDI (solo Chrome)
- Backend: Python, FastAPI, server MCP, LLM via OpenRouter
- DB: PostgreSQL con pgvector

## Setup rapido

Il progetto è in fase di progettazione: i comandi arrivano con la milestone M1 (vedi [Roadmap](docs/ROADMAP.md)).

## Documentazione

- [Architettura](docs/ARCHITECTURE.md)
- [Schema DB](docs/DATABASE_SCHEMA.md)
- [Convenzioni di codice](docs/CONVENTIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Backlog e idee](docs/BACKLOG.md)
- [Direzioni per la skin della UI](docs/features/ui-skin.md)
