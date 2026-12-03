# Roadmap

## Perimetro

piezo è un synth modulare per musica elettronica strumentale (elettronica, colonne sonore, techno, ambient), con un agente come collaboratore. Fuori dal perimetro: voce, campioni, registrazione di strumenti, mix e master da DAW. Brani con voce e strumenti acustici sono un altro prodotto (campioni, modelli generativi esterni, mix e master).

## Stato corrente

L'ondata 1 ha portato il codice del gusto ([features/drafts.md](features/drafts.md)): misure nel tempo, brani giudicabili, giri di bozze con impegni scelti nella pagina, il vincolo di novità e il ponte con Motio sui cue di un video. Prima, M8a, il brano senza UI a tracce che i client MCP creano e renderizzano in background ([features/songs.md](features/songs.md)), il pannello Livelli, le funzioni opzionali per account, il rack completo di M6 e M5: momenti, render offline con lo stesso `engine.wasm`, feature audio, giudizi ed embedding CLAP ([features/moments.md](features/moments.md)). Online su https://synth.esse.dev con OAuth 2.1 e MCP su `/mcp`.

Diagnosi del 3 dicembre 2026 ([concept](concepts/concept-d-musica.html)): piezo sa produrre un brano ma non sa scegliere cosa produrre. La libreria del gusto è vuota (nessun momento giudicato in produzione), il ciclo che la userebbe (M7) non era iniziato, e i brani veri finiscono in patch enormi cablate a mano. Il lavoro è ordinato in tre ondate, ognuna chiusa da una prova vera; dell'ondata 1 restano la prova e i giudizi dell'utente.

Restano da fare a mano la prova di M5 in produzione ([features/moments.md](features/moments.md) #Prova a mano), quella di M4 con Claude Code vero ([features/mcp.md](features/mcp.md) #Collegare un client), il distacco dei cavi per lo spinotto con mouse e trackpad, e una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **Ondata 1, il gusto: M7 ridotto**. Il ciclo creativo per i brani: bozze che divergono per costruzione e un vincolo di novità, sopra misure nel tempo e giudizi. Compone un client MCP (Claude Code); piezo salva bozze, impegni e giudizi. Un LLM dentro piezo (OpenRouter) solo quando la pagina dovrà proporre bozze da sola. Si chiude con il teaser di Motio rifatto con piezo e confrontato all'orecchio con il generatore di Motio. In ordine:
  - [ ] G1: trenta momenti giudicati all'orecchio dall'utente, dalle demo, dalle patch generative e dal kit del teaser (lavoro dell'utente, con la lista dei candidati preparata)
  - [ ] La prova: eseguire `experiments/teaser-round/compose.py`, confrontare all'orecchio i tre mix con la musica del generatore di Motio, passarli al controllo degli accenti di Motio, scegliere e giudicare una bozza nella pagina e tarare la soglia di novità (oggi 0,12, mai tarata)
- [ ] **Ondata 2, la struttura delle patch: M9**. Sub-patch ([features/subpatch.md](features/subpatch.md)), manopole esposte, scene ([features/scenes.md](features/scenes.md)). Si chiude rifacendo Patch Test (76 moduli, 30 solo per contare il tempo) con una manciata di sub-patch. In ordine:
  - [ ] S1: sub-patch: definizioni copiate nella patch con il legame alla patch d'origine, prese Ingresso e Uscita, srotolamento con id stabili in TypeScript e in Python, patch v4; nel canvas entrare e uscire, creare da una selezione
  - [ ] S2: manopole esposte: parametri di una sub-patch che muovono uno o più parametri interni, ciascuno con il suo intervallo
  - [ ] S3: scene della patch: valori di manopole con un nome, richiamo con scivolamento, i parametri a scatti alla battuta successiva; barra delle scene nella pagina
  - [ ] S4: scene nei brani: un evento scena al battito su una traccia, al posto delle curve scritte a mano
  - [ ] S5: libreria delle voci: sub-patch salvate e giudicate, da cui l'agente compone
- [ ] **Ondata 3, la comodità di produzione**. Si chiude con un brano scritto a mano nella pagina. In ordine:
  - [ ] P1: clip ripetute nei brani
  - [ ] P2: instradamento per nota, per un kit di batteria su una traccia sola
  - [ ] P3: livello della traccia automatizzabile e limitatore sul mix
  - [ ] P4: sequencer da 16 passi con accento, durata e probabilità per passo
  - [ ] P5 (M8b): il brano nella pagina. La misura di quante tracce regge il worklet con un motore per traccia; il caso condiviso per la conversione da battiti a secondi, che oggi esiste solo in Python (`backend/app/songs/timeline.py`); il play del documento nel worklet; timeline e piano roll con curve e scene
