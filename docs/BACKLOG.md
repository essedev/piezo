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

Emerso da una prova del 2026-11-24: un agente ha fatto via MCP la musica di un teaser video di 20 s (12 patch "motio teaser - ..."). Render come audio, prove fuori dalla patch dal vivo, arrangiamento in tracce e automazione sono arrivati con M8a ([features/songs.md](features/songs.md)). Resta:

- Instradamento per nota: note mandate a voci diverse per un kit di batteria su più note (oggi serve una traccia, con la sua patch, per ogni suono)
- `replace_patch` che mette i default dei parametri come `add_module` (oggi vuole ogni parametro esplicito, e una patch intera da circa 3 KB va incollata nella chiamata); `render_patch`, `render_audio`, `save_patch` e le tracce dei brani li mettono già
- Guida più compatta nelle risposte di `render_patch` (circa 1,5 KB ripetuti a ogni chiamata)
- La similarità CLAP dipende molto dalla descrizione: lo stesso suono misura 0,13 come "cinematic impact hit" e 0,31 come "crash cymbal and bass drum hit"; valutare di suggerire più descrizioni o di riportare la migliore fra alcune varianti
- Brani: cambi di tempo dentro il brano, e render delle tracce in parallelo su più thread (wasmtime lascia il GIL durante le chiamate) se i brani lunghi diventano la norma

## Emozioni

- Baseline con i modelli di mood di Essentia (addestrati su brani interi: su suoni isolati sbagliano spesso)
- Modello personale piccolo addestrato sulle etichette, quando ce ne sono qualche centinaio
- LLM con audio in input per un ascolto diretto dei render (verificare i modelli disponibili su OpenRouter)
- Modelli migliori di CLAP su macussy, con un lavoratore che chiede i render al backend (solo HTTPS in uscita, niente porte aperte verso il Mac); CLAP resta il modello base calcolato su terra, e le impronte degli altri modelli vanno in una tabella per render e modello invece che nelle colonne di `render` ([features/moments.md](features/moments.md) #Embedding)

## Motore

- Il motore in wasmtime suona le patch polifoniche circa in tempo reale (il pad del teaser, con riverbero: 16,7 s per 19,8 s di audio), la cassa 90 volte più veloce: capire dove va il tempo (copie per voce dei moduli dopo la tastiera, riverberi per voce) prima di ottimizzare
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
