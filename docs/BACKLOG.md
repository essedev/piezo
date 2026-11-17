# Backlog

Tutto ciò che non è nella ROADMAP, per area e senza ordine.

## UI e skin

- Skin definitiva: tre direzioni esplorate e una combinazione proposta in [features/ui-skin.md](features/ui-skin.md)
- Il cristallo come display del suono: pulsa alla frequenza, si illumina col volume, le sfaccettature seguono gli armonici
- Il cristallo come display dell'emozione: colore dalla valenza, ritmo della pulsazione dall'attivazione
- Minerali diversi per forme d'onda diverse (quarzo sinusoide, ametista dente di sega, ossidiana rumore)
- Cristallo come shader WebGL alimentato dai dati audio reali
- La libreria di suoni come collezione di cristalli
- Icona PNG del logo per installare piezo come app, solo se un giorno serve un manifest: oggi ci sono il wordmark e la favicon SVG ([concept del logo](concepts/concept-a-logo.html))

## Creazione con l'LLM

- Botta e risposta: l'utente suona una frase, l'LLM risponde con una variazione
- Blocchi nuovi inventati dall'LLM su richiesta (un sequencer che si inceppa, un LFO che segue il meteo)
- Vincoli creativi proposti dall'LLM (tre note, un solo filtro, 70 bpm)
- Albero genealogico dei suoni: ogni sessione parte da una mutazione, l'utente sceglie quali rami tenere
- Controllo parziale: l'utente decide quali manopole l'LLM può toccare
- Primo caso di test: ricreare il momento "il protagonista scopre che tutto è una bugia" (pad lento, filtro che si apre, cambio armonico inatteso)

## Emozioni

- Baseline con i modelli di mood di Essentia (addestrati su brani interi: su suoni isolati sbagliano spesso)
- Modello personale piccolo addestrato sulle etichette, quando ce ne sono qualche centinaio
- LLM con audio in input per un ascolto diretto dei render (verificare i modelli disponibili su OpenRouter)
- Modelli migliori di CLAP su macussy, con un lavoratore che chiede i render al backend (solo HTTPS in uscita, niente porte aperte verso il Mac); CLAP resta il modello base calcolato su terra, e le impronte degli altri modelli vanno in una tabella per render e modello invece che nelle colonne di `render` ([features/moments.md](features/moments.md) #Embedding)

## Motore

- Polifonia sui cavi (decisa in ARCHITECTURE): parametro `voices` sulla tastiera con allocazione delle voci, buffer per voce nel grafo, una copia del DSP Faust per voce, somma delle voci nell'uscita
- Oversampling 2-4x sui blocchi non lineari, quando arrivano distorsioni o filtri saturati
- SIMD128 nel build WASM (deterministico, a differenza di relaxed SIMD) se il carico lo richiede
- Livello per presa d'uscita esposto dal worklet: oggi i cavi pulsano tutti allo stesso modo quando l'audio è acceso; con il livello si accendono solo quelli che portano segnale, e con la loro ampiezza

## Backend e account

- Distribuzione delle modifiche della sessione dal vivo via Postgres `LISTEN/NOTIFY`, quando il backend dovrà girare in più processi: oggi le distribuisce in memoria e gira con `--workers 1`. Il protocollo non cambia ([features/live-session.md](features/live-session.md) #Processo)
- Passkey accanto a email e password per il login della pagina ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave)
- Pagina di iscrizione, se piezo si apre ad altri utenti: il modello è già per utente

## Piattaforme

- Contenitore JUCE 8 con la UI React in WebView: app Mac nativa e plugin AU/VST3
- Ingresso chitarra o microfono a bassa latenza (richiede l'app nativa)
- Caricatore di catture Neural Amp Modeler per ampli e pedali
