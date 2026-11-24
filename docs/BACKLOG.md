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

## MCP per agenti che producono musica

Emerso da una prova del 2026-11-24: un agente ha fatto via MCP la musica di un teaser video di 20 s (12 patch "motio teaser - ..."). Progettare i timbri per intento, il catalogo, le misure di `render_patch` e il motore deterministico hanno funzionato bene; consegnare il brano no. L'audio è uscito solo renderizzando in locale con `piezo_engine.py`, arrangiamento e mix sono stati fatti fuori da piezo. In ordine di priorità:

- Un tool `render_audio`: patch (JSON o id), note e durata, restituisce un link temporaneo al FLAC più l'hash del motore. Oggi `render_patch` restituisce solo le misure e scarta l'audio, e un client MCP non può creare momenti, quindi un agente sente un suono ma non può consegnarlo
- Patch di prova che non toccano la patch dal vivo: `render_patch` e `save_patch` che accettano una patch come argomento senza aprirla nella pagina. Oggi ogni prova passa dalla patch aperta dell'utente: una ventina di versioni nella sua cronologia, il documento che diventa modificato e il ripristino a mano alla fine
- Un arrangiamento in una chiamata: più patch con le loro note, guadagno e pan, in uscita le tracce separate e il mix. In alternativa, momenti creabili dall'MCP con un permesso dedicato
- Automazione e instradamento per nota: eventi di parametro con il loro istante dentro la sequenza (oggi aggirati con la velocity sul filtro o la nota cablata sull'attacco), e note mandate a voci diverse per un kit di batteria su più note (oggi serve una patch per ogni suono)
- `replace_patch` che mette i default dei parametri come `add_module` (oggi vuole ogni parametro esplicito, e una patch intera da circa 3 KB va incollata nella chiamata)
- Guida più compatta nelle risposte di `render_patch` (circa 1,5 KB ripetuti a ogni chiamata) e un avviso quando la sequenza intera satura, anche se l'estratto ascoltato no
- Bug: nel binding Python `_push` passa la velocity così com'è, e un `1` intero letto da JSON fa fallire wasmtime con `TypeError`; va convertita in float
- Bug da capire: sulle patch con rumore (clap, rullante, hat) le misure di `render_patch` differiscono da un render locale con lo stesso `engine.wasm` (hash `47e73f8e...`) fino a 0,16 dB RMS e 1 dB di picco, mentre su una cassa coincidono al centesimo; il render locale è deterministico, quindi lo scarto sta lato server (seed del rumore, durata o finestra di misura)
- La similarità CLAP dipende molto dalla descrizione: lo stesso suono misura 0,13 come "cinematic impact hit" e 0,31 come "crash cymbal and bass drum hit"; valutare di suggerire più descrizioni o di riportare la migliore fra alcune varianti

## Emozioni

- Baseline con i modelli di mood di Essentia (addestrati su brani interi: su suoni isolati sbagliano spesso)
- Modello personale piccolo addestrato sulle etichette, quando ce ne sono qualche centinaio
- LLM con audio in input per un ascolto diretto dei render (verificare i modelli disponibili su OpenRouter)
- Modelli migliori di CLAP su macussy, con un lavoratore che chiede i render al backend (solo HTTPS in uscita, niente porte aperte verso il Mac); CLAP resta il modello base calcolato su terra, e le impronte degli altri modelli vanno in una tabella per render e modello invece che nelle colonne di `render` ([features/moments.md](features/moments.md) #Embedding)

## Motore

- Oversampling 2-4x sui blocchi non lineari, quando arrivano distorsioni o filtri saturati
- SIMD128 nel build WASM (deterministico, a differenza di relaxed SIMD) se il carico lo richiede
- Livello per presa d'uscita esposto dal worklet: oggi i cavi pulsano tutti allo stesso modo quando l'audio è acceso; con il livello si accendono solo quelli che portano segnale, e con la loro ampiezza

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
