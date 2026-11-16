# Architettura

## Visione d'insieme

piezo è uno strumento musicale software a blocchi, pensato per creare suoni e musica insieme a un LLM. L'utente non è necessariamente un musicista: l'LLM porta la teoria (armonia, struttura, sintesi), l'utente porta il gusto e le scelte. Il sistema accumula i giudizi dell'utente su quali emozioni provoca un suono e li usa per capirlo sempre meglio.

Tre principi guidano il progetto:

- **Suono affidabile**: il motore audio è uno solo, e suona identico nel browser e nel backend.
- **Tutto è dati**: patch, collegamenti, manopole e note sono JSON. Per questo un LLM può leggere e modificare lo strumento come lo fa la UI.
- **L'autorialità resta all'utente**: l'LLM lavora sullo strumento come l'utente, ma ogni sua modifica si vede, si annulla e resta nella cronologia di chi ha fatto cosa. Nulla entra in un brano o in un momento salvato senza un gesto dell'utente.

## Componenti

```
  Browser (Chrome)                             Backend
┌──────────────────────────────┐        ┌────────────────────────────────┐
│ frontend/  React + TS        │        │ backend/  FastAPI              │
│ canvas, moduli, cavi         │◄──────►│ - sessione dal vivo + MCP      │
│                              │ opera- │ - orchestrazione LLM           │
│ AudioWorklet + engine.wasm   │ zioni  │ - render offline (engine.wasm) │
│ (suona in tempo reale)       │        │ - analisi audio ed emozioni    │
└──────────────────────────────┘        └───────────────┬────────────────┘
                                                        │
  Client MCP (Claude Code, …)                           │
  da qualunque computer ─── HTTPS + OAuth 2.1 ──► /mcp  │
                                                        │
                                        PostgreSQL + pgvector
```

piezo vive online: pagina, backend e database stanno su un server; l'audio gira nel browser di chi suona, quindi il server tiene solo stato, MCP e, da M5, i render offline. In sviluppo lo stesso insieme gira in locale con Docker Compose.

- **Motore** (`engine/`): C++ puro, senza dipendenze da framework. Contiene i blocchi DSP (scritti in Faust e generati in C++), i moduli che parlano con l'esterno del grafo (tastiera e uscita, scritti a mano in C++) e il grafo che li collega secondo la patch. Renderizza a blocchi interni fissi da 32 campioni, qualunque sia il buffer di chi lo ospita: è ciò che rende il suono indipendente dall'host. Accetta modifiche al grafo mentre suona, e i moduli che restano conservano il loro stato; l'ordine di calcolo e l'ordine delle somme seguono il rango dei moduli (gli id in ordine), non la storia delle modifiche, così una patch suona uguale in qualunque ordine sia stata costruita. Si compila in un solo bersaglio, WebAssembly con Emscripten: lo stesso `engine.wasm` gira nell'AudioWorklet del browser e nel backend tramite wasmtime. I test unitari del C++ possono girare in nativo per velocità, ma i render che contano escono solo dal WASM.
- **Frontend** (`frontend/`): un canvas illimitato dove i moduli si posizionano, si spostano e si collegano con i cavi; ogni pannello si disegna dalla definizione del blocco. Gestisce MIDI e tastiera del computer e ospita il motore in un AudioWorklet.
- **Backend** (`backend/`): gestisce account e accessi (login della pagina e server di autorizzazione OAuth per l'MCP); tiene lo stato della sessione dal vivo e lo distribuisce a browser e client MCP; salva patch, momenti, render ed etichette; renderizza le patch offline con lo stesso motore; misura le feature audio e calcola gli embedding; espone gli strumenti all'LLM via MCP; orchestra le chiamate all'LLM.
- **DB** (PostgreSQL + pgvector): libreria personale di suoni, etichette emotive, embedding per la ricerca per somiglianza, cronologia delle sessioni.

## Decisioni chiave

- **Web app per Chrome, non app nativa (per ora)**. Il cuore del progetto è il ciclo con l'LLM e la libreria, che vivono in Python e nel database; una UI web si costruisce più in fretta e si integra meglio. Per synth suonati via MIDI Chrome su Mac regge qualità e latenza. Scartato JUCE come primo contenitore: serve solo per chitarra in ingresso, plugin AU/VST3 o app installata, nessuno dei quali è un requisito oggi. Resta la strada per dopo: JUCE 8 può ospitare la stessa UI React in una WebView, e il motore è già C++.
- **Un solo binario WASM per browser e backend, non un modulo nativo**. Il backend deve poter renderizzare una patch senza browser per misurarla e farla correggere all'LLM; il suono deve essere identico nei due posti, altrimenti le misure non valgono. WASM ha un'aritmetica in virgola mobile definita dallo standard, quindi lo stesso binario dà gli stessi campioni ovunque giri. Un modulo nativo no, e l'abbiamo misurato: su un blocco con retroazione non lineare il nativo arm64 diverge dal WASM dal primo campione, con un errore intorno a -30 dB rispetto al segnale, anche compilato senza FMA (le funzioni matematiche delle due librerie standard sono diverse). Lo stesso WASM in Node e in wasmtime dà invece lo stesso hash, e lo dà anche a blocchi da 128 e da 512. Il costo è un render più lento (25 ms per 10 s di audio contro circa 15 del nativo), irrilevante offline. Scartato nanobind.
- **Il grafo dei blocchi è nostro, non quello di Web Audio**. Web Audio collega i nodi a pacchetti da 128 campioni: modulazioni e retroazioni funzionerebbero male e il render offline non sarebbe identico. Tutto il grafo gira dentro un unico AudioWorklet.
- **Moduli con carattere, e che si spiegano**. Ogni modulo ha un nome di carattere (l'elenco è nelle schede in `engine/modules/docs/`) e accanto il nome tecnico, così chi suona impara anche il vocabolario vero. Il Cristallo è l'origine del suono, come il quarzo che vibra quando riceve corrente: da qui il nome del progetto. Ogni modulo ha una scheda di studio in `engine/modules/docs/<tipo>.md` (cos'è, come funziona, controlli, prese, cosa provare), mostrata nel pannello Studio della UI e pensata per essere letta anche dall'LLM. Gli id dei tipi restano tecnici (`osc`, `ladder`): sono il contratto delle patch. Ogni modulo dichiara anche due caratteristiche: la famiglia (cosa fa nel suono: tempo, caso, suono, timbro, dinamica, ingressi e uscite) e il comportamento (attivo se produce qualcosa da solo, passivo se agisce su ciò che riceve, dal vivo se lo suona l'utente). Da qui si ricava se una patch si muove da sola: quando contiene un modulo attivo della famiglia tempo. Sul canvas si leggono senza etichette: il pannello di ogni modulo ha il colore della sua famiglia, i moduli attivi hanno un LED acceso e quelli dal vivo un LED che si accende mentre si suona.
- **Online e con account fin dall'inizio**. Oggi l'utente è uno solo, ma piezo potrebbe diventare un'app per altri: ogni dato appartiene a un utente (patch, sessione dal vivo, cronologia, accessi concessi), il login è per utente (email e password, con hash nel database; le passkey dopo) e la registrazione è chiusa, gli account si creano con un comando. Aprirla vorrà dire aggiungere una pagina di iscrizione, non rifare il modello. Scartata una password unica in una variabile d'ambiente: più rapida oggi, da riscrivere il giorno in cui gli utenti diventano due. La sessione della pagina sta sul server: un cookie HttpOnly con un token casuale, di cui il database tiene solo l'hash. Scartato il JWT, che non si revoca: uscire o disattivare un utente deve chiudere davvero l'accesso.
- **MCP aggiornato alla specifica 2026-07-28, protetto con OAuth 2.1**. Il server MCP vive nel backend, raggiungibile in HTTP da qualunque computer: sul PC di chi lo usa non gira nessun processo. Usa l'SDK Python ufficiale (2.x, `MCPServer`) e il protocollo senza stato della nuova specifica. Il backend è anche il server di autorizzazione: codice di autorizzazione con PKCE, registrazione dei client con Client ID Metadata Document e, per compatibilità, registrazione dinamica (deprecata dalla specifica), metadati del server di autorizzazione (RFC 8414) e della risorsa protetta (RFC 9728), token legati a questa risorsa (RFC 8707) e `iss` nelle risposte (RFC 9207), refresh token. Due permessi: lettura e modifica della patch. L'accesso passa dal login della pagina e da una schermata di consenso; i client collegati si vedono e si revocano dalla UI. Scartato un fornitore di identità esterno: meno codice, ma una dipendenza e un costo per un'app a un utente.
- **Blocchi DSP in Faust**. La libreria standard di Faust copre oscillatori senza aliasing, filtri ladder, inviluppi, delay e riverberi; un blocco si scrive in poche decine di righe e diventa C++. Le licenze dei singoli moduli della libreria vanno verificate quando si sceglie un blocco.
- **La patch JSON è il contratto unico**. Motore, frontend, backend e LLM leggono e scrivono lo stesso formato, versionato con `schema_version`.
- **Canvas illimitato, UI guidata dai dati, skin separata**. Il canvas usa React Flow (pan, zoom, trascinamento, collegamenti). Ogni modulo è disegnato come un dispositivo piatto, largo in unità come un modulo hardware, con manopole e una fascia di jack. I cavi sono corde simulate (Verlet) con spinotti, appese sopra i moduli come su un rack vero; la simulazione gira solo mentre un cavo si muove. Due modalità sulla stessa scena: classica, con barre e palette, e immersiva, a tutta finestra (mai lo schermo intero del browser) con pannelli flottanti che spariscono mentre si suona. Il tasto destro sul canvas apre un menu della pagina per modulo, cavo o spazio vuoto, costruito sulle stesse operazioni. Ogni blocco dichiara i suoi controlli (manopole, interruttori, jack) e la loro disposizione; la UI li disegna da lì, e lo stile è un tema a parte. Così la skin definitiva (vedi [ui-skin](features/ui-skin.md)) si applica più avanti senza toccare il resto.
- **Emozioni senza fine-tuning**. L'LLM ragiona su tre livelli: feature audio misurate (brillantezza, ruvidità, attacco, registro, modo, tempo) mappate su valenza e attivazione; embedding testo-audio (CLAP) per cercare per descrizione e misurare la distanza dall'intento; le etichette dell'utente recuperate come esempi nel prompt. Un modello personale addestrato sulle etichette arriva solo quando ce ne sono abbastanza.
- **Si etichetta il momento, non il suono isolato**. Un timbro da solo trasmette poco; l'emozione nasce da patch, sequenza e armonia insieme. L'unità che si ascolta, si renderizza e si etichetta è il *momento*.
- **Un solo livello di operazioni per UI e LLM**. Ogni modifica alla patch è un'operazione descritta come dato (aggiungi, rimuovi o sposta un modulo, collega, scollega, colora un cavo, imposta un parametro, sostituisci la patch) con il suo autore. La UI e l'MCP usano le stesse operazioni; da qui vengono annulla e ripeti, la cronologia di chi ha fatto cosa e la sincronizzazione fra browser e backend.
- **LLM via MCP, sulla sessione dal vivo**. I tool MCP sono un involucro sottile sulle operazioni, più la lettura del catalogo e dello stato. Il backend tiene la patch della sessione; browser e client MCP sono due client che inviano operazioni e ricevono gli aggiornamenti via WebSocket, così un client MCP muove i blocchi che l'utente sta guardando. Le modifiche dell'LLM si applicano subito, perché si annullano e restano nella cronologia; scartata l'alternativa delle proposte da accettare una per una, che rende lenta proprio la co-creazione.
- **Il backend è il padrone della patch, le operazioni esistono in TypeScript e in Python**. Il backend applica ogni operazione, tiene la versione corrente della patch, la cronologia con l'autore e annulla e ripeti, e trasmette ogni cambio ai client. Il browser applica le proprie operazioni subito, per non far aspettare chi suona, e le manda al backend; il backend le applica sulla patch corrente, anche se nel frattempo è cambiata, e le rifiuta solo se lì non sono valide, e il browser riapplica sopra ogni modifica confermata quelle ancora in attesa (dettagli in [features/live-session.md](features/live-session.md)). Così un client MCP lavora anche senza nessuna pagina aperta, cosa che serve quando l'LLM lavora da solo (M5). Le due implementazioni restano allineate con casi di test condivisi, gli stessi file JSON eseguiti in Vitest e in pytest. Scartata l'alternativa del browser come padrone, con il backend come semplice ponte: una sola implementazione, ma l'MCP non funzionerebbe senza piezo aperto. Patch dal vivo e cronologia si salvano su Postgres già da M3.
- **Polifonia sui cavi**. Un cavo porta fino a 16 voci e ogni modulo elabora tutte quelle che riceve, come in VCV Rack; la tastiera decide quante voci usare con un parametro. La patch non cambia forma con la polifonia e i moduli non sanno di essere polifonici. Scartata la duplicazione esplicita di una sezione del grafo per voce, che aggiunge un concetto alla patch e all'LLM. Oggi la tastiera è monofonica: l'implementazione è nel [BACKLOG](BACKLOG.md).
- **LLM via OpenRouter**. Gateway multi-modello; i modelli si scelgono al momento consultando il catalogo, compresi quelli con audio in input.
- **In produzione un'origine sola dietro Caddy, con il motore compilato nelle immagini**. Caddy serve la pagina con COOP e COEP, prende da solo il certificato HTTPS e passa al backend API, WebSocket, MCP e OAuth: stessa origine, come il proxy di Vite in sviluppo. `engine.wasm` si compila in un solo stage del Dockerfile (`deploy/`), con Emscripten e Faust alle stesse versioni dello sviluppo, e da lì va sia nella pagina sia nell'immagine del backend; scartato il file compilato sul Mac e passato alle immagini, che lega il deploy agli strumenti installati in locale. Faust compilato su Linux dà al Ladder un C++ con i registri in un altro ordine e quindi un `engine.wasm` con byte diversi da quello del Mac, ma lo stesso suono sullo scenario dei test d'identità: il vincolo che conta è che pagina e backend usino lo stesso file, e `make prod-smoke` lo verifica.

## Ciclo di creazione

1. L'utente descrive un'intenzione o suona qualcosa.
2. L'LLM propone una patch o una modifica, con gli esempi più vicini dalla libreria dell'utente.
3. Il backend renderizza il momento e ne misura feature ed embedding.
4. Se il risultato è lontano dall'intento, l'LLM corregge e si torna al punto 3.
5. L'utente ascolta, gira le manopole, salva ed etichetta. La libreria cresce.

## Audio nel browser

- L'AudioContext si crea a 48 kHz con `latencyHint: "interactive"`; la latenza si misura con `baseLatency + outputLatency` e si mostra in UI.
- Nel thread audio non si alloca memoria: niente garbage collector, niente click.
- Il thread della pagina compila `engine.wasm` e lo passa al worklet, che lo istanzia in modo sincrono tramite il binding JS (`engine/bindings/js`).
- Le modifiche alla struttura (moduli e cavi) arrivano al worklet come messaggio con un numero di generazione. Note e parametri passano su una coda lock-free in SharedArrayBuffer; un parametro indirizza il modulo con la sua posizione nella patch di una generazione, e il worklet lo trattiene finché non ha quella patch. Il worklet risponde con livelli e contatori di errori su un secondo buffer condiviso. SharedArrayBuffer richiede gli header COOP/COEP sul server.
- Oversampling 2-4x su filtri e distorsioni contro l'aliasing: non c'è ancora, arriva con i blocchi che lo richiedono (vedi [BACKLOG](BACKLOG.md)).
- Web MIDI c'è solo su Chrome: è il browser supportato.

## Boundary

- Il **motore** non conosce UI, rete né database: riceve una patch ed eventi, produce campioni.
- Il **frontend** non fa DSP in JavaScript: tutto il suono passa dal motore.
- Il **backend** non sta nel percorso audio in tempo reale: renderizza offline e lavora sui dati.
- L'**LLM** modifica la patch solo con le operazioni, come la UI; non salva brani o momenti senza un gesto dell'utente.
