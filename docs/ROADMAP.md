# Roadmap

## Stato corrente

M2 chiusa: la patch v1 si modifica su un canvas illimitato (moduli trascinabili, cavi, palette, annulla e ripeti, salvataggio locale, importa ed esporta) mentre il motore suona, senza ripartire. Prossimo: M3, la sessione dal vivo con l'MCP. Da provare a mano una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

Stime in ore con coding agent, a occhio.

- [ ] **M3: sessione dal vivo e MCP** (20-30 h). Backend FastAPI padrone della patch (operazioni in Python, con i casi di test condivisi con il TypeScript; cronologia, annulla e ripeti lato server; sessione salvata su file), WebSocket verso il browser con riallineamento se le versioni divergono, server MCP via HTTP con le operazioni come tool, più la lettura di catalogo, patch e schede Studio. Lo schema della patch passa ai modelli Pydantic, da cui escono JSON Schema per l'MCP e tipi per il frontend. Nella UI le modifiche dell'LLM sono riconoscibili nella cronologia.
- [ ] **M4: libreria e render** (20-30 h). Postgres + pgvector, render offline con lo stesso `engine.wasm` via wasmtime, feature audio ed embedding CLAP, salvataggio di patch, momenti e render.
- [ ] **M5: ciclo creativo con l'LLM** (15-25 h). Proposta e correzione delle patch, etichette emotive, ricerca per somiglianza nella libreria.
