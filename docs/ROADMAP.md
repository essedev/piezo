# Roadmap

## Stato corrente

M6 chiusa: il rack completo per patch generative grandi. Ogni parametro si modula con un cavo, i cavi portano fino a 16 voci (patch v3), i moduli di spazio e i mixer sono stereo, il catalogo ha una trentina di tipi nuovi, fra cui Oblò e Arcobaleno calcolati dal motore, e il canvas regge 253 moduli con le cornici con nome; la demo "Nebbia di vetro" li mette insieme. Dopo M6, la vista immersiva ha un salvaschermo guidato dall'analisi che il motore fa della sua uscita. Prima, M5: momenti registrati dalla pagina, render offline con lo stesso `engine.wasm`, feature audio, giudizi ed embedding CLAP con la ricerca per descrizione e per somiglianza ([features/moments.md](features/moments.md)), che la pagina non usa ancora. Online su https://synth.esse.dev con OAuth 2.1 e MCP su `/mcp`. Restano da fare a mano la prova di M5 in produzione ([features/moments.md](features/moments.md) #Prova a mano), quella di M4 con Claude Code vero (passi in [features/mcp.md](features/mcp.md) #Collegare un client), il distacco dei cavi per lo spinotto con mouse e trackpad, e una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M7: ciclo creativo con l'LLM**. Proposta e correzione delle patch col render e la similarità all'intento ([ARCHITECTURE.md](ARCHITECTURE.md) #Ciclo di creazione), con i momenti giudicati dell'utente come esempi; ricerca per descrizione e per somiglianza nella libreria della pagina.
