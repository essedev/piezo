# Roadmap

## Stato corrente

M3 chiusa: account a registrazione chiusa, patch dal vivo sul server con annulla condiviso e sincronizzazione via WebSocket, "Le mie patch" sul server, stack di produzione dietro Caddy pronto da mettere online. Prossimo: M4, l'MCP con OAuth e la messa online. Da provare a mano una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M4: MCP con OAuth**. Server MCP nel backend sulla specifica 2026-07-28 (SDK Python 2.x); server di autorizzazione OAuth 2.1 con PKCE, Client ID Metadata Document e registrazione dinamica, metadati RFC 8414 e RFC 9728, token legati alla risorsa, `iss`, refresh token, permessi di lettura e modifica; schermata di consenso e client collegati revocabili dalla UI; tool per catalogo, patch, schede Studio, operazioni, annulla e nota di prova; E2E con un client MCP vero. Messa online sull'hosting scelto. Requisiti di dettaglio in [features/mcp.md](features/mcp.md).
- [ ] **M5: libreria e render**. pgvector, render offline con lo stesso `engine.wasm` via wasmtime, feature audio ed embedding CLAP, momenti e render salvati.
- [ ] **M6: ciclo creativo con l'LLM**. Proposta e correzione delle patch, etichette emotive, ricerca per somiglianza nella libreria.
