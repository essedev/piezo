# Roadmap

## Stato corrente

M8 in corso: M8a ha portato il brano senza UI, un documento a tracce che i client MCP creano e renderizzano in background, con mix e tracce separate ([features/songs.md](features/songs.md)); `render_patch` e `render_audio` suonano anche patch che non sono quella dal vivo, con l'automazione. Prima di M8, il pannello Livelli per isolare a orecchio i pezzi di una patch mentre suona e le funzioni opzionali accese e spente per account. M6 ha dato il rack completo per patch generative grandi: ogni parametro si modula con un cavo, i cavi portano fino a 16 voci (patch v3), stereo, Oblò e Arcobaleno calcolati dal motore, cornici con nome, e un salvaschermo guidato dall'analisi dell'uscita del motore. M5: momenti registrati dalla pagina, render offline con lo stesso `engine.wasm`, feature audio, giudizi ed embedding CLAP con la ricerca per descrizione e per somiglianza ([features/moments.md](features/moments.md)), che la pagina non usa ancora. Online su https://synth.esse.dev con OAuth 2.1 e MCP su `/mcp`. Restano da fare a mano la prova di M5 in produzione ([features/moments.md](features/moments.md) #Prova a mano), quella di M4 con Claude Code vero (passi in [features/mcp.md](features/mcp.md) #Collegare un client), il distacco dei cavi per lo spinotto con mouse e trackpad, e una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M8: piezo per fare musica**. Ogni pezzo nuovo è una funzione spegnibile (finestra Funzioni). Il brano è un documento JSON con la sua `schema_version`: tempo in battiti con BPM e metro, tracce con la propria copia della patch (più il legame alla patch d'origine), guadagno, pan, clip di note e curve di automazione; il render lo converte in secondi con la regola dei momenti. In ordine:
  - [x] Funzioni accese e spente per account
  - [x] M8a: il brano senza UI. Modello e tabella, render nel backend (mix e tracce separate), tool MCP per crearlo e renderizzarlo, `render_audio`, prove che non toccano la patch dal vivo, i bug della voce "MCP per agenti che producono musica" del [BACKLOG](BACKLOG.md)
  - [ ] M8b: timeline e piano roll sullo stesso modello, con le curve di automazione; prima, la misura di quante tracce regge il worklet con un motore per traccia
  - [ ] M8c: griglia di clip lanciati per scene, sui clip della timeline
  - [ ] Moduli di sequenza nella patch (sequencer lunghi, pattern, sezioni), indipendenti dal resto
- [ ] **M7: ciclo creativo con l'LLM**. Proposta e correzione delle patch col render e la similarità all'intento ([ARCHITECTURE.md](ARCHITECTURE.md) #Ciclo di creazione), con i momenti giudicati dell'utente come esempi; ricerca per descrizione e per somiglianza nella libreria della pagina.
