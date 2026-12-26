# piezo - Istruzioni per Claude

## Cos'è

Synth modulare software per Chrome, co-creato con un LLM: blocchi DSP posati e collegati su un canvas illimitato, comandabile anche via MCP, un motore audio unico per browser e backend, una libreria personale di suoni etichettati per emozione. Il perché delle scelte è in `docs/ARCHITECTURE.md`.

## Stack e layout

- `engine/`: C++20 + blocchi Faust; un solo build WASM (Emscripten), usato dal browser e dal backend (wasmtime)
- `frontend/`: React + TS strict + Vite, AudioWorklet, Web MIDI
- `backend/`: Python 3.14 con `uv`, FastAPI + SQLAlchemy 2 async (asyncpg) + Alembic + Pydantic v2, mypy strict e ruff; per feature in `app/` (`core`, `engine`, `patch`, `live`, `library`, `moments`, `render`, `songs`, `audio`, `clap`, `users`, `auth`, `oauth`, `mcp`); server MCP su `/mcp` (specifica 2026-07-28, SDK Python 2.x) con il server di autorizzazione OAuth 2.1 nello stesso backend (`docs/features/mcp.md`). In arrivo: LLM via OpenRouter
- DB: PostgreSQL 18 + pgvector in Docker Compose (`docker-compose.yml`, credenziali in `.env.example`)
- `contracts/`: casi di test condivisi fra TypeScript e Python, una cartella per ogni logica che vive nelle due lingue (`ls contracts`)
- `experiments/`: prove fuori dal prodotto, ognuna con il comando per lanciarla in testa allo script e l'output in `out/` non versionato (`video-intro`: l'intro di un video suonata da piezo, il pad e la colonna Vetro, a confronto in `ab.html`; `teaser-round`: un client MCP compone il teaser di Motio come giro di tre bozze sui suoi cue, la prova dell'ondata 1, e `balance.py` le bilancia con le misure del render; `patch-test-voices`: Berlin minimal riscritto con voci e scene accanto all'originale, la prova dell'ondata 2; `song-load`: quanto costa al thread audio un motore per traccia)

Porte (portsage): Vite 4690, FastAPI 4691, Postgres 4692, installazione in proprio 4696 (4697 nel suo smoke).

## Comandi

- `make install`: controlla i tool del README, installa le dipendenze del frontend (con Chromium per Playwright) e del backend
- `make dev`: compila `engine.wasm` (copiato in `frontend/public/`), avvia Postgres, applica le migrazioni e avvia insieme FastAPI con reload su 4691 e Vite su 4690; `make dev-be` e `make dev-fe` uno solo dei due
- `make user-create email=... name="..."`: crea un account (la registrazione è chiusa), chiede la password senza eco; cambio password e disattivazione con `cd backend && uv run python -m app.users.cli set-password|deactivate --email ...`
- `make engine`: solo il build del motore
- `make clap`: il modello CLAP in `backend/models/clap/` (scarica, verifica ed esporta in ONNX con `backend/scripts/export_clap.py`, torch solo lì); se c'è già non fa niente. `cd backend && uv run python -m app.render.cli embed-missing` calcola gli embedding che mancano, in produzione `make terra-embed-missing`; `refresh-features` (`make terra-refresh-features`) rifà le feature di una `FEATURES_VERSION` vecchia dall'audio salvato
- `make db-up`, `make db-migrate`, `make db-revision msg="..."`: Postgres in Docker, `alembic upgrade head`, nuova migrazione autogenerata
- `make test`: identità del motore (Node e wasmtime), test Vitest del frontend, test pytest del backend, E2E Playwright in Chromium (avvia o riusa backend e Vite; il progetto `setup` crea l'utente `e2e@piezo.test` nel database di sviluppo e fa login); `make test-backend` solo il backend
- `make check`: format, lint, typecheck, build e test; prima di ogni push
- `make prod-smoke`, `make prod-up`: lo stack di produzione in locale su https://localhost:4694, dietro un Caddy che fa le veci di quello di terra (immagini da `deploy/Dockerfile`)
- `make selfhost-smoke`: `compose.selfhost.yml` come lo avvia chi installa piezo in proprio (primo account e demo in Chromium con `frontend/e2e-selfhost`, client MCP, riavvio), in un progetto Compose suo; `docs/SELF_HOSTING.md`. Un tag `v*` pubblica le sue immagini (`.github/workflows/release.yml`)
- Produzione su terra (`synth.esse.dev`): deploy automatico al push su `main` (`.github/workflows/deploy.yml`); `make terra-user-create email=... name="..."`, `make terra-logs`

## Convenzioni

Vedi `docs/CONVENTIONS.md`. Le più facili da violare:

- La patch JSON è il contratto unico: un cambio di schema alza `schema_version` e aggiorna motore, frontend e backend nello stesso commit.
- Nel percorso audio niente allocazioni, lock, eccezioni o I/O, in C++ come nel worklet.
- Nessun DSP in JavaScript e nessun grafo Web Audio fra i blocchi: il grafo vive nel motore.
- I pannelli si disegnano dalla definizione dei blocchi; stile solo nel tema.
- Il canvas è derivato dalla patch: ogni modifica passa da un'operazione con il suo inverso (`frontend/src/features/patch/lib/operations.ts`), mai stato parallelo.
- Una funzione opzionale nuova va in `FEATURES` (`frontend/src/features/preferences/lib/features.ts`) e da spenta sparisce da menu e barre.
- Le operazioni esistono in TypeScript e in Python (`backend/app/patch/operations.py`): si cambiano insieme, con un caso in `contracts/operations/` che gira in Vitest e in pytest. Lo stesso vale per lo srotolamento delle sub-patch (`engine/bindings/js/unroll.ts`, `backend/app/patch/unroll.py`, casi in `contracts/unroll/`): il motore riceve sempre la patch srotolata, nella pagina (`AudioEngine.sync`) e nel backend (`app/render/engine.py`). Stessa regola per lo scivolamento delle scene (`glide.ts`, `glide.py`), per l'inserimento delle voci (`voice.ts`, `backend/app/patch/voice.py`) e per i brani in secondi (`engine/bindings/js/song.ts`, `backend/app/songs/timeline.py`).

## Gotcha

- Solo Chrome: Web MIDI non c'è su Safari.
- SharedArrayBuffer richiede gli header COOP/COEP, anche sul dev server di Vite.
- Il render del backend deve restare identico bit per bit a quello del browser: stesso `engine.wasm` (via wasmtime), mai un build nativo per i render. Se divergono, le misure sulle emozioni non valgono.
- Un momento diventa campioni con `renderMoment` (binding JS) e `render_moment` (binding Python): conversione da secondi a campioni e ordine degli eventi (note e cambi di parametro) si cambiano insieme, con il caso `engine/tests/identity/moment.json`. Cambiare il calcolo di una feature audio alza `FEATURES_VERSION` (`backend/app/render/features.py`).
- Vite serve la copia `frontend/public/engine.wasm`: dopo una modifica in `engine/` serve `make engine`, non c'è rebuild automatico.
- Un modulo Faust nuovo va aggiunto anche a `PIEZO_FAUST_MODULES` in `engine/CMakeLists.txt`, con `declare piezo_inputs` e `piezo_outputs` coerenti con il DSP, ogni presa con il suo segnale (`id=Etichetta:audio|control|gate`): altrimenti `piezo_init` fallisce. Ogni modulo nuovo porta la sua scheda in `engine/modules/docs/`.
- In un modulo Faust ogni manopola continua passa da `smooth` di `engine/modules/piezo.lib`, mai da `si.smoo`: quest'ultimo parte da zero, e la prima nota di un render esce fino a 18 dB più piano. Lo verifica `engine/tests/modules/modules.test.ts`.
- Faust si compila con `-ftz 1`: `-ftz 2` in Faust 2.88 genera C++ non valido sui segnali ricorsivi negati.
- La latenza mostrata viene dal dispositivo di uscita: con cuffie o casse Bluetooth sale intorno ai 240 ms, non è un problema del motore.
- Gli id dei moduli sono ASCII minuscolo: il motore ordina calcoli e somme per id ordinati (rank), e l'ordine deve essere lo stesso in JS e in Python.
- `/mcp` controlla l'header `Host` contro `PUBLIC_URL` (DNS rebinding): in sviluppo si chiama `http://localhost:4690/mcp`, non il backend su 4691, e il proxy di Vite per `/mcp` deve lasciare l'`Host` com'è (`changeOrigin: false`).
- Nell'AudioWorklet mancano API comuni come `TextDecoder`: il binding JS (`engine/bindings/js`) usa solo ciò che c'è anche lì.
- Senza `backend/models/clap/` il backend parte, ma i render si salvano senza embedding e la ricerca per descrizione risponde 503; i test di CLAP falliscono. `make dev-be` e `make test-backend` chiamano `make clap`; il backend tenta il caricamento una volta sola, quindi dopo `make clap` va riavviato. Le descrizioni per CLAP vanno in inglese: in italiano trova il suono giusto 2 volte su 10.
- Il backend legge il catalogo dei moduli da `engine/build/engine.wasm` con il binding Python di `engine/bindings/python`: senza `make engine` non parte, e i suoi test nemmeno.
- La pagina parla col backend solo attraverso il proxy di Vite (`/api`, `/ws`): stessa origine, così il cookie di sessione funziona. Senza backend su 4691 la pagina mostra l'errore e non arriva al login.
- Le richieste non sicure sotto `/api` vogliono `Origin` fra `ALLOWED_ORIGINS` e un corpo JSON, altrimenti 403 (difesa CSRF in `backend/app/auth/origin.py`); anche il logout manda `{}`. Una feature che usa l'utente corrente importa `current_user` (HTTP) o `websocket_user` (handshake WebSocket) da `backend/app/auth/deps.py`.
- I test del backend droppano e ricreano il database `piezo_test` sul Postgres di Compose: un solo `pytest` alla volta.
- In `backend/` la cartella `alembic/` delle migrazioni ombreggia il pacchetto per l'isort di ruff: è dichiarato `known-third-party` in `pyproject.toml`.
- `backend/app/clap/` è la chiave della cache dell'esportazione di CLAP (immagini e CI): toccare un file lì la fa rifare, quindi quello che riguarda CLAP ma non il modello sta fuori.
- Una route nuova del backend fuori da `/api`, `/ws`, `/mcp`, `/authorize`, `/token`, `/register`, `/revoke`, `/.well-known` e `/health` va aggiunta anche a `deploy/Caddyfile`: altrimenti in produzione risponde la pagina.
- Un file Python nuovo fuori da `backend/app` e `backend/alembic`, o un file del motore che il backend legge a runtime, va copiato anche in `deploy/Dockerfile`.
- Il backend distribuisce le modifiche della sessione dal vivo in memoria e tiene in `app.state` i render dei brani in corso: gira come un processo solo (`--workers 1`), finché la distribuzione non passa da `LISTEN/NOTIFY` (`docs/features/live-session.md`) e i render da una coda.
- La patch dal vivo e le preferenze dell'utente E2E stanno sul server e passano da un test all'altro: ogni spec parte da `resetLivePatch` (`frontend/e2e/live-patch.ts`), che riaccende anche tutte le funzioni, quelle sui momenti anche da `clearMoments` (`frontend/e2e/moments.ts`), e Playwright gira con un worker solo.
- L'issuer OAuth è `PUBLIC_URL`, confrontato come stringa esatta: in sviluppo `http://localhost:4690`, l'origine di Vite, che inoltra al backend `/authorize`, `/token`, `/register`, `/revoke`, `/.well-known` e `/mcp`. Un client MCP in sviluppo usa `http://localhost:4690/mcp`, non la porta del backend. `/consent` invece è una pagina (`App.tsx` sceglie per percorso) e non va nel proxy.
- Nei test dei Client ID Metadata Document si sostituiscono `cimd.resolve_host` e `cimd.open_transport`, mai il resolver del processo: lo scaricamento si connette all'IP già controllato, non al nome.
- Le route OAuth parlano OAuth (form, `error`/`error_description`, niente cookie) e stanno fuori da `/api`, quindi fuori dal controllo dell'Origin; il consenso e i client collegati sono API della pagina sotto `/api/oauth`, con cookie e Origin.
- Le demo stanno in `patches/demos/` (manifest più un file per demo), lette dal backend (`DEMOS_DIR`, copiate in `deploy/Dockerfile` in tutti e due gli stage) e dalla pagina (`templates.ts`, con la cartella in `server.fs.allow` di Vite): una demo nuova va nel manifest.
- Le voci di fabbrica stanno in `patches/voices/` (manifest più un file per voce, `docs/features/subpatch.md` #Factory voices), lette solo dal backend (`VOICES_DIR`): una voce nuova o ritoccata passa da `backend/tests/test_factory_voices.py`, che la suona e la tiene al livello del suo ruolo.
- L'ingombro dei moduli sul canvas lo calcola il backend (`backend/app/patch/footprint.py`) imitando `module-node.tsx`, `knob.tsx` e il tema: cambiare il disegno di un dispositivo (padding, altezze, font) vuol dire aggiornare la formula, e `frontend/e2e/footprint.spec.ts` lo verifica entro 1 px.
- Le immagini di riferimento per la skin si generano con la skill `image` (API a pagamento: stima e conferma prima del batch).
