# piezo - Istruzioni per Claude

## Cos'è

Synth modulare software per Chrome, co-creato con un LLM: blocchi DSP collegati in un rack, un motore audio unico per browser e backend, una libreria personale di suoni etichettati per emozione. Il perché delle scelte è in `docs/ARCHITECTURE.md`.

## Stack e layout

- `engine/`: C++20 + blocchi Faust; un solo build WASM (Emscripten), usato dal browser e dal backend (wasmtime)
- `frontend/`: React + TS strict + Vite, AudioWorklet, Web MIDI
- `backend/`: FastAPI + SQLAlchemy async + Alembic, server MCP, LLM via OpenRouter
- DB: PostgreSQL + pgvector

Porte (portsage): Vite 4690, FastAPI 4691, Postgres 4692.

## Comandi

Nessuno ancora: Makefile e scaffold arrivano con la milestone M1 (`docs/ROADMAP.md`).

## Convenzioni

Vedi `docs/CONVENTIONS.md`. Le più facili da violare:

- La patch JSON è il contratto unico: un cambio di schema alza `schema_version` e aggiorna motore, frontend e backend nello stesso commit.
- Nel percorso audio niente allocazioni, lock, eccezioni o I/O, in C++ come nel worklet.
- Nessun DSP in JavaScript e nessun grafo Web Audio fra i blocchi: il grafo vive nel motore.
- I pannelli si disegnano dalla definizione dei blocchi; stile solo nel tema.

## Gotcha

- Solo Chrome: Web MIDI non c'è su Safari.
- SharedArrayBuffer richiede gli header COOP/COEP, anche sul dev server di Vite.
- Il render del backend deve restare identico bit per bit a quello del browser: stesso `engine.wasm` (via wasmtime), mai un build nativo per i render. Se divergono, le misure sulle emozioni non valgono.
- Le immagini di riferimento per la skin si generano con la skill `image` (API a pagamento: stima e conferma prima del batch).
