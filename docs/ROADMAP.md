# Roadmap

## Stato corrente

M1 chiusa: il motore (tastiera monofonica, oscillatore, filtro ladder, inviluppo, VCA, uscita) gira come `engine.wasm` in un AudioWorklet e suona dalla tastiera del computer; identico bit per bit in Node e in wasmtime. Da provare a mano: una tastiera MIDI vera e l'ascolto. Architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

Stime in ore con coding agent, a occhio.

- [x] **M1: motore minimo suonabile** (15-25 h). Oscillatore, filtro ladder, inviluppo e VCA in Faust; grafo C++ che li collega; build WASM in un AudioWorklet, con il test di identità (stesso hash in Node e in wasmtime, a blocchi da 128 e da 512); pagina Chrome che suona da tastiera MIDI e tastiera del computer, con la latenza misurata a schermo. Scaffold di `engine/`, `frontend/`, Makefile.
- [ ] **M2: patch JSON e rack** (20-30 h). Schema della patch; rack con blocchi e cavi disegnati dalla definizione dei blocchi; UI semplice ma a tema; salvataggio e caricamento locale.
- [ ] **M3: backend e libreria** (20-30 h). FastAPI, Postgres + pgvector, render offline con lo stesso `engine.wasm` via wasmtime, feature audio ed embedding CLAP, salvataggio di patch, momenti e render.
- [ ] **M4: ciclo con l'LLM** (15-25 h). Server MCP con gli strumenti del rack, proposta e correzione delle patch, etichette emotive, ricerca per somiglianza nella libreria, cronologia di chi ha fatto cosa.
