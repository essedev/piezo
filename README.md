# piezo

Synth modulare software che si suona nel browser e si co-crea con un LLM: blocchi come hardware da collegare, un motore audio unico e un modello che impara quali emozioni ti danno i suoni.

## Stack

- Motore audio: C++ con blocchi DSP scritti in Faust, compilato in un unico WebAssembly che gira nel browser e nel backend (wasmtime)
- Frontend: React + TypeScript + Vite, AudioWorklet, Web MIDI (solo Chrome)
- Backend: Python, FastAPI, account con login, patch dal vivo condivisa via WebSocket fra le schede, server MCP su `/mcp` protetto da OAuth 2.1, render offline dei momenti con lo stesso motore ed embedding CLAP in ONNX, brani a tracce scritti dai client MCP o a mano nella pagina, suonati nella pagina e renderizzati in background, giri di bozze fra cui l'utente sceglie e giudica nella pagina; in arrivo LLM via OpenRouter
- DB: PostgreSQL 18 con pgvector, in Docker

## Setup rapido

Servono Chrome, Node 24 o più recente, `pnpm`, `faust`, `emscripten`, `cmake`, `uv`, `clang-format` e Docker (su Mac: `brew install node pnpm faust emscripten cmake uv clang-format` e Docker Desktop o OrbStack).

```bash
make install
make user-create email=tu@example.com name="Il tuo nome"   # la registrazione è chiusa
make dev      # backend (Postgres in Docker) e pagina su http://localhost:4690 in Chrome
make check    # format, lint, typecheck, build e test
```

Dal menu principale, sotto "Nuova patch", si parte da una patch vuota o da una demo, da un giro che suona da solo a un pad da suonare con i tasti fino a una patch generativa in quattro cornici. Si suona con la tastiera del computer (tasti bianchi su A S D F G H J K L, neri su W E T Y U O P, Z e X per l'ottava) o con una tastiera MIDI.

Un client MCP come Claude Code lavora sulla stessa patch che hai aperto: `claude mcp add --transport http piezo http://localhost:4690/mcp` (in produzione `https://synth.esse.dev/mcp`), poi `/mcp` dentro Claude Code per il login e il consenso. Dettagli in [MCP con OAuth](docs/features/mcp.md).

## Produzione

piezo gira su `terra` all'indirizzo https://synth.esse.dev, con il giro di deploy degli altri progetti sul server (in `server-ops`, `docs/NEW-APP.md`). Ogni push su `main` passa da GitHub Actions: `make check`, poi le due immagini su GHCR (`ghcr.io/essedev/piezo`, tag `<sha>` per il backend e `<sha>-proxy` per la pagina), poi `~/deploy.sh piezo <sha>` su terra, che copia i file di `deploy/manifest`, decifra `.env.prod.enc` e ricrea lo stack: migrazioni, backend, proxy. Il motore, la pagina e il backend si compilano dentro le immagini, sul server non si builda niente.

Davanti c'è Caddy di terra, condiviso fra le app: TLS, Cloudflare e header d'origine sono suoi. Raggiunge sulla rete Docker `web` il proxy di piezo, che serve la pagina con gli header che servono all'audio e passa al backend `/api`, `/ws`, `/health` e le route di MCP e OAuth; Postgres non è esposto. Il backend è un processo solo (la sessione dal vivo vive in memoria), quindi il deploy è `recreate`: durante il riavvio Caddy tiene in attesa le richieste e la pagina si ricollega da sola.

```bash
make prod-smoke                                    # lo stack di produzione in locale, dietro un Caddy che fa le veci di quello di terra, poi lo smonta
make prod-up                                       # lo stesso, acceso su https://localhost:4694 (prod-logs, prod-down)
make terra-user-create email=tu@example.com name="Il tuo nome"   # account su terra, la registrazione è chiusa
make terra-logs                                    # log dello stack su terra
make terra-embed-missing                           # embedding CLAP dei render che non l'hanno
ssh terra "~/deploy.sh piezo <sha>"                # rollback a un commit con le immagini su GHCR
```

I segreti di produzione stanno in Infisical, ambiente `prod` del progetto in `.infisical.yaml` (oggi la sola password di Postgres); il modo di cambiarli è in `.env.example`. Il backup notturno del database lo fa terra, dichiarato in `deploy/backup.env`.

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
- [Momenti, render e feature](docs/features/moments.md)
- [Brani](docs/features/songs.md)
- Concept visivi di logo, cavi, colori e salvaschermo, con le varianti scartate: le pagine HTML in `docs/concepts/`
