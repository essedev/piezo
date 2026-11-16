# Roadmap

## Stato corrente

M2 chiusa: la patch v1 si modifica su un canvas illimitato mentre il motore suona, senza ripartire. Dopo, un ciclo sullo strumento (moduli come dispositivi, moduli che suonano da soli, modelli di partenza, schede Studio) e il piano per portarlo online. Prossimo: M3, backend online e sessione dal vivo, poi M4 con l'MCP. Da provare a mano una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M3: backend online e sessione dal vivo**. FastAPI e Postgres con la prima migrazione; utenti con registrazione chiusa (account creati da comando) e login della pagina; la patch dal vivo passa al backend, con le operazioni anche in Python (casi di test condivisi con il TypeScript), cronologia, annulla e ripeti lato server; WebSocket con versioni e riallineamento; "Le mie patch" sul server; Docker Compose per sviluppo e produzione, con gli header COOP/COEP. Lo schema della patch passa ai modelli Pydantic. Protocollo e regole della sessione in [features/live-session.md](features/live-session.md).
- [ ] **M4: MCP con OAuth**. Server MCP nel backend sulla specifica 2026-07-28 (SDK Python 2.x); server di autorizzazione OAuth 2.1 con PKCE, Client ID Metadata Document e registrazione dinamica, metadati RFC 8414 e RFC 9728, token legati alla risorsa, `iss`, refresh token, permessi di lettura e modifica; schermata di consenso e client collegati revocabili dalla UI; tool per catalogo, patch, schede Studio, operazioni, annulla e nota di prova; E2E con un client MCP vero. Messa online sull'hosting scelto. Requisiti di dettaglio in [features/mcp.md](features/mcp.md).
- [ ] **M5: libreria e render**. pgvector, render offline con lo stesso `engine.wasm` via wasmtime, feature audio ed embedding CLAP, momenti e render salvati.
- [ ] **M6: ciclo creativo con l'LLM**. Proposta e correzione delle patch, etichette emotive, ricerca per somiglianza nella libreria.
