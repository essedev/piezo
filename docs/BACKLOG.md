# Backlog

Tutto ciò che non è nella ROADMAP, per area e senza ordine.

## UI e skin

- Skin definitiva: tre direzioni esplorate e una combinazione proposta in [features/ui-skin.md](features/ui-skin.md)
- Il cristallo come display del suono: pulsa alla frequenza, si illumina col volume, le sfaccettature seguono gli armonici
- Il cristallo come display dell'emozione: colore dalla valenza, ritmo della pulsazione dall'attivazione
- Minerali diversi per forme d'onda diverse (quarzo sinusoide, ametista dente di sega, ossidiana rumore)
- Cristallo come shader WebGL alimentato dai dati audio reali, sul canvas: lo shader esiste già come scena del salvaschermo (`frontend/src/features/screensaver/lib/shaders.ts`), nutrito dall'analisi dell'uscita del motore
- Salvaschermo: scegliere la scena invece della rotazione ogni 90 secondi (lasciato aperto nel [concept](concepts/concept-c-salvaschermo.html))
- La libreria di suoni come collezione di cristalli
- Icona PNG del logo per installare piezo come app, solo se un giorno serve un manifest: oggi ci sono il wordmark e la favicon SVG ([concept del logo](concepts/concept-a-logo.html))

## Creazione con l'LLM

- Botta e risposta: l'utente suona una frase, l'LLM risponde con una variazione
- Blocchi nuovi inventati dall'LLM su richiesta (un sequencer che si inceppa, un LFO che segue il meteo)
- Vincoli creativi proposti dall'LLM (tre note, un solo filtro, 70 bpm)
- Albero genealogico dei suoni: ogni sessione parte da una mutazione, l'utente sceglie quali rami tenere
- Controllo parziale: l'utente decide quali manopole l'LLM può toccare
- Primo caso di test: ricreare il momento "il protagonista scopre che tutto è una bugia" (pad lento, filtro che si apre, cambio armonico inatteso)
- Bozze proposte dalla pagina senza un agente collegato, con un LLM via OpenRouter dentro piezo: in M7 compone un client MCP e piezo salva bozze, impegni e giudizi
- Nella pagina del giro, la mappa della somiglianza (brani già fatti e bozze proiettati dagli embedding CLAP, con la soglia di novità) e la vicinanza di ogni bozza all'intento scritto: nel mock del [concept](concepts/concept-d-musica.html), non costruite nell'ondata 1

## MCP per agenti che producono musica

Emerso da una prova del 2026-11-24: un agente ha fatto via MCP la musica di un teaser video di 20 s (12 patch "motio teaser - ..."). Render come audio, prove fuori dalla patch dal vivo, arrangiamento in tracce e automazione sono arrivati con M8a ([features/songs.md](features/songs.md)). Resta:

- `replace_patch` che mette i default dei parametri come `add_module` (oggi vuole ogni parametro esplicito, e una patch intera da circa 3 KB va incollata nella chiamata); `render_patch`, `render_audio`, `save_patch` e le tracce dei brani li mettono già
- Guida più compatta nelle risposte di `render_patch` (circa 1,5 KB ripetuti a ogni chiamata)
- La similarità CLAP dipende molto dalla descrizione: lo stesso suono misura 0,13 come "cinematic impact hit" e 0,31 come "crash cymbal and bass drum hit"; valutare di suggerire più descrizioni o di riportare la migliore fra alcune varianti
- Brani: cambi di tempo dentro il brano, e render delle tracce in parallelo su più thread (wasmtime lascia il GIL durante le chiamate) se i brani lunghi diventano la norma

Emerso da una composizione via MCP del 2026-11-27: un brano techno fatto dentro una sola patch dal vivo, con la struttura in secondi simulata da una rampa (Miele), soglie (Soglia) e 16 porte logiche (Bivio), perché i tool dei brani non erano ancora esposti dalla produzione; poi convertito in un brano a sei tracce. Resta:

- Ripartire da zero la patch dal vivo: un comando nella pagina e un tool MCP che azzerano orologi, sequencer e inviluppi. Oggi orologi e rampe partono quando la patch si apre o quando si aggiunge un modulo, e l'unico modo di sentire una patch generativa dall'inizio è salvarla e riaprirla. Nel codice esiste solo il pezzo a metà: `PiezoEngine.syncPatch` (`engine/bindings/js/piezo_engine.ts`) conserva lo stato dei moduli che restano, così il suono non riparte, e `loadPatch` ricrea il motore (`piezo_init`) ma è chiamato solo alla costruzione del worklet (`frontend/src/audio/engine-worklet.ts`), che non ha un messaggio per rifarlo; in `engine/src/api.cpp` non c'è un `piezo_reset` e i moduli non hanno un reset di stato (solo l'ingresso `reset` di Carillon e ritmo euclideo, che riporta al primo passo). Manca: un export del motore che azzera lo stato senza cambiare la patch (o `loadPatch` rifatto sullo stesso worklet), il messaggio nel worklet, il comando nella pagina e il tool MCP
- Leggere una patch salvata senza aprirla: `get_patch` (`backend/app/mcp/read_tools.py`) legge solo la patch dal vivo, e `open_patch` (`backend/app/mcp/library_tools.py`) con `patch_id` la sostituisce, cosa che cambia il documento dell'utente; serve `get_patch` con `patch_id`, o un tool di sola lettura, per copiare o confrontare una patch senza toccare la pagina. Oggi l'unico giro è creare un brano con una traccia da `patch_id` e leggerlo con `get_song` e `include_patches`. La prova dell'ondata 2 doveva rifare la patch salvata Patch Test (76 moduli) e si è fatta sul brano che ne deriva (Berlin minimal), perché un client in sola lettura non poteva leggerla senza aprirla
- Risposte dei tool dei brani più corte: `set_track` e `remove_track` restituiscono il riassunto della patch di ogni traccia del brano (circa 20 KB con una traccia grande), a ogni cambio. Basterebbe la traccia cambiata più l'elenco delle altre
- L'agente non si accorge che l'utente cambia patch nella pagina: lo scopre da una scrittura fallita. Buco ristretto: ogni scrittura (`result` in `backend/app/mcp/write_tools.py`) già riporta `document` e `version`, quindi il cambio di patch si vede nel risultato di una scrittura riuscita, ma `expected_version` rifiuta solo se la versione è cambiata, non dice che il documento è un altro. Forma più piccola: l'errore di conflitto (`conflict`) e il risultato di `render_patch` riportano anche `document`, così l'agente vede subito che il nome è cambiato

## Equilibrio del mix

Dopo l'ascolto del 4 dicembre 2026 (bassi troppo forti, volumi bassi) e le misure in [features/songs.md](features/songs.md) #Equilibrio del mix. Rifare l'equilibrio delle bozze del teaser con una regola fissa (`experiments/teaser-round/balance.py`) ha portato il volume a -12 LUFS e tolto un po' di bassi, ma non il suono cupo: ogni voce melodica di quelle bozze sta sotto i 500 Hz, e né il guadagno né un filtro aperto di tre ottave la schiarisce. Resta:

- Comporre con voci più chiare: l'agente che compone legge gli avvisi del render e cambia le patch (forme d'onda, filtri, voci della libreria), non solo i guadagni. Va provato con un giro di bozze nuovo
- Tarare le soglie degli avvisi (65% di bassi, 5% sopra i 500 Hz) con i giudizi dell'utente
- Le misure di equilibrio anche in `render_patch`, per scegliere una voce prima di metterla in un brano

## Brani nella pagina

Dopo la prima versione di M8b (P5, [features/songs.md](features/songs.md) #La pagina):

- Suonare da una battuta: oggi un brano suona solo dall'inizio. Saltare le note prima e portare i parametri al loro valore è facile; il difficile è lo stato dei moduli che contano il tempo da soli (un Pendolo dentro una traccia partirebbe fuori fase rispetto al brano). Una via: rendere in fretta, senza suono, fino al punto scelto prima di partire
- Trascinare clip e note sulla timeline e nel piano roll, allungare una nota, cambiarne la velocità
- Scrivere a mano curve, livello ed eventi scena (oggi si vedono e basta, li scrive un agente)
- Chiedere dalla pagina il render del backend di un brano scritto a mano, per ascoltarlo col limitatore e il volume finale e giudicarlo
- Il limitatore nel worklet del brano, se la differenza fra pagina e render si sente

## Struttura delle patch

- Sub-patch dentro sub-patch: la patch v4 ne ammette un livello solo ([features/subpatch.md](features/subpatch.md) #Limiti)
- Dentro una sub-patch il cavo che parte da un Ingresso ha il colore dell'audio anche quando porta altezza o gate: il colore viene dal tipo generico `inlet`, non da cosa riceve l'istanza. Va dato il segnale ricavato (quello della presa dell'istanza) al disegno dei cavi e degli anelli dell'Ingresso
- Lo scivolamento di una scena in battute quando c'è un `tempo`, oltre che in secondi; e la battuta contata dalla nascita del Pendolo nel motore, non da quando la pagina lo vede la prima volta (dopo un ricaricamento della pagina il conteggio riparte)
- Griglia di clip lanciati per scene (era M8c), sopra le clip della timeline di M8b e le scene della patch

## Emozioni

- Feature misurate mappate su valenza e attivazione, come prevede [ARCHITECTURE](ARCHITECTURE.md) #Decisioni chiave (Emozioni senza fine-tuning): era nel perimetro di M7, rimasta fuori dall'ondata 1
- Baseline con i modelli di mood di Essentia (addestrati su brani interi: su suoni isolati sbagliano spesso)
- Modello personale piccolo addestrato sulle etichette, quando ce ne sono qualche centinaio
- LLM con audio in input per un ascolto diretto dei render (verificare i modelli disponibili su OpenRouter)
- Modelli migliori di CLAP su macussy, con un lavoratore che chiede i render al backend (solo HTTPS in uscita, niente porte aperte verso il Mac); CLAP resta il modello base calcolato su terra, e le impronte degli altri modelli vanno in una tabella per render e modello invece che nelle colonne di `render` ([features/moments.md](features/moments.md) #Embedding)

## Motore

- Il motore in wasmtime suona le patch polifoniche circa in tempo reale (il pad del teaser, con riverbero: 16,7 s per 19,8 s di audio), la cassa 90 volte più veloce: capire dove va il tempo (copie per voce dei moduli dopo la tastiera, riverberi per voce) prima di ottimizzare
- Oversampling 2-4x sui blocchi non lineari, quando arrivano distorsioni o filtri saturati
- SIMD128 nel build WASM (deterministico, a differenza di relaxed SIMD) se il carico lo richiede
- Livello per presa d'uscita esposto dal worklet: oggi i cavi pulsano tutti allo stesso modo quando l'audio è acceso; con il livello si accendono solo quelli che portano segnale, e con la loro ampiezza
- Sidechain sulla Diga (`engine/modules/compressor.dsp`): un ingresso esterno che comanda la compressione, per la cassa che abbassa gli altri suoni. Oggi la Diga rileva il livello dal suo stesso segnale (`level` in `process`). Vanno aggiunti l'ingresso in `piezo_inputs` con il suo segnale (`audio`) e la normalizzazione a `in` quando è scollegato, con `piezo_outputs` invariato e coerente col DSP; il modulo è già in `PIEZO_FAUST_MODULES` (`engine/CMakeLists.txt`), la scheda `engine/modules/docs/compressor.md` descrive la nuova presa, e l'ingombro sul canvas lo calcola il backend (`backend/app/patch/footprint.py`), da verificare con `frontend/e2e/footprint.spec.ts` dopo la presa nuova. Il perché: la cassa che abbassa il resto è il gesto base della techno e oggi non ha un modo diretto

## Ascolto dei livelli

- L'LLM non sa cosa sta isolando l'utente: `get_session` potrebbe riportare muti, solo e "Ascolta qui", così non scambia un silenzio voluto per un errore della patch
- Sul canvas il modulo ascoltato con "Ascolta qui" non è segnato, e i cavi a valle continuano a pulsare anche se non arrivano all'uscita
- Tracce separate di un momento: un render per livello, con gli stessi cavi silenziati (il motore lo sa già fare), per riascoltare un momento a livelli e per consegnare stem dall'MCP

## Backend e account

- Distribuzione delle modifiche della sessione dal vivo via Postgres `LISTEN/NOTIFY`, quando il backend dovrà girare in più processi: oggi le distribuisce in memoria e gira con `--workers 1`. Il protocollo non cambia ([features/live-session.md](features/live-session.md) #Processo)
- Passkey accanto a email e password per il login della pagina ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave)
- Pagina di iscrizione, se piezo si apre ad altri utenti: il modello è già per utente

## Piattaforme

- Contenitore JUCE 8 con la UI React in WebView: app Mac nativa e plugin AU/VST3
- Ingresso chitarra o microfono a bassa latenza (richiede l'app nativa)
- Caricatore di catture Neural Amp Modeler per ampli e pedali
