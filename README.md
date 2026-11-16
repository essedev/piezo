# piezo

Synth modulare software che si suona nel browser e si co-crea con un LLM: blocchi come hardware da collegare, un motore audio unico e un modello che impara quali emozioni ti danno i suoni.

## Stack

- Motore audio: C++ con blocchi DSP scritti in Faust, compilato in un unico WebAssembly che gira nel browser e nel backend (wasmtime)
- Frontend: React + TypeScript + Vite, AudioWorklet, Web MIDI (solo Chrome)
- Backend: Python, FastAPI, account con login, patch dal vivo condivisa via WebSocket fra le schede; in arrivo server MCP, LLM via OpenRouter
- DB: PostgreSQL con pgvector, in Docker

## Setup rapido

Servono Chrome, Node 24 o più recente, `pnpm`, `faust`, `emscripten`, `cmake`, `uv`, `clang-format` e Docker (su Mac: `brew install node pnpm faust emscripten cmake uv clang-format` e Docker Desktop o OrbStack).

```bash
make install
make user-create email=tu@example.com name="Il tuo nome"   # la registrazione è chiusa
make dev      # backend (Postgres in Docker) e pagina su http://localhost:4690 in Chrome
make check    # format, lint, typecheck, build e test
```

Dal menu Modelli si parte da una patch già pronta, da un giro che suona da solo a un pad da suonare con i tasti. Si suona con la tastiera del computer (tasti bianchi su A S D F G H J K L, neri su W E T Y U O P, Z e X per l'ottava) o con una tastiera MIDI.

## Produzione

Su un server con Docker e un dominio che punta lì (porte 80 e 443 aperte), senza altri tool: il motore, la pagina e il backend si compilano dentro le immagini.

```bash
cp .env.example .env    # tieni solo il blocco Produzione: DOMAIN, POSTGRES_PASSWORD, ...
make prod-up            # build, migrazioni, avvio; HTTPS automatico con Let's Encrypt
make prod-user-create email=tu@example.com name="Il tuo nome"
make prod-logs          # log di tutti i servizi
```

Caddy è l'unica porta d'ingresso: serve la pagina con gli header che servono all'audio e passa al backend `/api`, `/ws`, `/health` e le route di MCP e OAuth; Postgres non è esposto. Ogni `make prod-up` rifà le immagini e applica le migrazioni prima di avviare il backend. `make prod-smoke` prova tutto in locale su https://localhost:4694 e poi lo smonta.

## Documentazione

- [Architettura](docs/ARCHITECTURE.md)
- [Schema DB](docs/DATABASE_SCHEMA.md)
- [Convenzioni di codice](docs/CONVENTIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Cicli di lavoro](docs/CYCLES.md)
- [Backlog e idee](docs/BACKLOG.md)
- [Direzioni per la skin della UI](docs/features/ui-skin.md)
- [Sessione dal vivo](docs/features/live-session.md)
- [MCP con OAuth](docs/features/mcp.md)
