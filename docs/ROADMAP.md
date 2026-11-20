# Roadmap

## Stato corrente

M5 chiusa: momenti registrati dalla pagina, render offline con lo stesso `engine.wasm`, feature audio, ascolto e giudizi, embedding CLAP con la ricerca per descrizione e per somiglianza, e i tool MCP per renderizzare, leggere e cercare ([features/moments.md](features/moments.md)); la pagina non usa ancora la ricerca. Online su https://synth.esse.dev con OAuth 2.1 e MCP su `/mcp` (M4), la patch dal vivo come documento da aprire e salvare. Restano da fare a mano la prova di M5 in produzione ([features/moments.md](features/moments.md) #Prova a mano), quella di M4 con Claude Code vero (passi in [features/mcp.md](features/mcp.md) #Collegare un client), il distacco dei cavi per lo spinotto con mouse e trackpad, e una tastiera MIDI vera. Storia dei cicli in [CYCLES.md](CYCLES.md), architettura in [ARCHITECTURE.md](ARCHITECTURE.md), idee e lavoro futuro in [BACKLOG.md](BACKLOG.md).

## Prossime milestone

- [ ] **M6: rack completo**. Tutto quello che serve per patch generative grandi come quelle di Bitwig Grid (circa 250 moduli; il motore ne regge 253 al 17% di un core):
  - [x] modulazione di ogni parametro: ogni parametro è anche una presa, la profondità sta sul cavo (`amount`), applicata a blocchi da 32 campioni; patch v3
  - [x] polifonia sui cavi (ARCHITECTURE #Polifonia sui cavi): parametro `voices` della Tastiera, una copia del modulo per voce, somma delle voci nell'uscita
  - [x] stereo dove serve: coppie sinistra/destra sui moduli di spazio e sui mixer, il destro scollegato riceve il sinistro
  - [x] circa 30 tipi nuovi, con blocchi che riassumono catene intere (un diffusore al posto di otto all-pass): spazio, timbro, suono, modulazione, caso e tempo, dinamica, strumenti
  - [x] oscilloscopio e spettro calcolati dal motore e disegnati dalla pagina, con il picco di ogni traccia
  - [x] canvas a 250 moduli: misura di pan, zoom e trascinamento, correzioni dove serve, cornici con nome per ordinare le patch grandi
- [ ] **M7: ciclo creativo con l'LLM**. Proposta e correzione delle patch col render e la similarità all'intento ([ARCHITECTURE.md](ARCHITECTURE.md) #Ciclo di creazione), con i momenti giudicati dell'utente come esempi; ricerca per descrizione e per somiglianza nella libreria della pagina.
