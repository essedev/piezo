# Roadmap

## Stato corrente

M4 chiusa e online su https://synth.esse.dev: server di autorizzazione OAuth 2.1 e server MCP su `/mcp` con i tool sulla patch dal vivo, deploy automatico su terra a ogni push su `main`. Canvas con il colore per tipo di segnale (patch schema v2), cavi a nastro e il logo. Resta da fare a mano la prova di M4 con Claude Code vero su https://synth.esse.dev/mcp (passi in [features/mcp.md](features/mcp.md) #Collegare un client), e quella con una tastiera MIDI vera. M5 in corso: momenti, render offline con lo stesso `engine.wasm`, feature audio e giudizi ci sono nel backend e nell'MCP ([features/moments.md](features/moments.md)); mancano la pagina (registrare un momento, la libreria dei momenti, ascoltare e giudicare) e gli embedding CLAP. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M5: libreria e render**. pgvector, render offline con lo stesso `engine.wasm` via wasmtime, feature audio ed embedding CLAP, momenti e render salvati.
- [ ] **M6: ciclo creativo con l'LLM**. Proposta e correzione delle patch, etichette emotive, ricerca per somiglianza nella libreria.
