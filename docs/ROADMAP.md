# Roadmap

## Stato corrente

M2 chiusa: la patch v1 si modifica su un canvas illimitato (moduli trascinabili, cavi, palette, annulla e ripeti, salvataggio locale, importa ed esporta) mentre il motore suona, senza ripartire. Prossimo: M3, la sessione dal vivo con l'MCP. Da provare a mano una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

Stime in ore con coding agent, a occhio.

- [x] **M2: canvas e operazioni** (25-35 h). Schema della patch con `schema_version` e layout separato dal suono; livello di operazioni con annulla e ripeti; motore che accetta modifiche mentre suona; canvas con moduli trascinabili e cavi; salvataggio locale.
- [ ] **M3: sessione dal vivo e MCP** (20-30 h). Backend FastAPI che tiene la patch della sessione, WebSocket verso il browser, server MCP con le operazioni come tool più lettura di catalogo e stato. Lo schema della patch passa ai modelli Pydantic, da cui escono JSON Schema per l'MCP e tipi per il frontend.
- [ ] **M4: libreria e render** (20-30 h). Postgres + pgvector, render offline con lo stesso `engine.wasm` via wasmtime, feature audio ed embedding CLAP, salvataggio di patch, momenti e render.
- [ ] **M5: ciclo creativo con l'LLM** (15-25 h). Proposta e correzione delle patch, etichette emotive, ricerca per somiglianza nella libreria.
