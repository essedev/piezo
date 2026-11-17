# Roadmap

## Stato corrente

M5 chiusa: momenti registrati dalla pagina, render offline con lo stesso `engine.wasm`, feature audio, ascolto e giudizi, embedding CLAP con la ricerca per descrizione e per somiglianza, e i tool MCP per renderizzare, leggere e cercare ([features/moments.md](features/moments.md)); la pagina non usa ancora la ricerca. Online su https://synth.esse.dev con OAuth 2.1 e MCP su `/mcp` (M4), la patch dal vivo come documento da aprire e salvare. Restano da fare a mano la prova di M5 in produzione ([features/moments.md](features/moments.md) #Prova a mano), quella di M4 con Claude Code vero (passi in [features/mcp.md](features/mcp.md) #Collegare un client), il distacco dei cavi per lo spinotto con mouse e trackpad, e una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M6: ciclo creativo con l'LLM**. Proposta e correzione delle patch col render e la similarità all'intento ([ARCHITECTURE.md](ARCHITECTURE.md) #Ciclo di creazione), con i momenti giudicati dell'utente come esempi; ricerca per descrizione e per somiglianza nella libreria della pagina.
