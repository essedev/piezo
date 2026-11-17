# Momenti, render e feature

Stato: realizzato in M5 (vedi [ROADMAP](../ROADMAP.md)), senza gli embedding CLAP. Codice in `backend/app/moments/` (momenti e giudizi), `backend/app/render/` (render, audio e feature), `backend/app/mcp/moment_tools.py` e, nella pagina, `frontend/src/features/moments/`; tabelle in [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #moment. Il perché delle scelte di fondo è in [ARCHITECTURE](../ARCHITECTURE.md) #Decisioni chiave.

## Il momento

Un momento è una patch suonata con una sequenza di note: l'unità che si ascolta, si renderizza e si giudica. Contiene:

- l'istantanea della patch intera (suono e layout), non un riferimento: la patch dal vivo va avanti e può non essere mai salvata, e un documento si sovrascrive. Il documento d'origine resta in `patch_id`, se c'era;
- le note, `{time_s, note, velocity, duration_s}`: inizio in secondi dall'inizio del momento, nota MIDI (60 è il do centrale), velocity da 0 a 1 come la legge la Tastiera, durata in secondi;
- la durata del render (fino a 60 s) e, se l'utente lo dichiara, il tempo in BPM;
- un titolo facoltativo, l'unica cosa che cambia dopo.

Limiti (`backend/app/moments/sequence.py`): al più 1000 note, una nota dura almeno 5 ms, nessuna nota inizia dopo la fine. Senza durata il momento dura fino alla fine dell'ultima nota più 2 s di rilascio; senza note la durata è obbligatoria. Al più 2000 momenti per utente.

Il render parte da un motore nuovo, con la patch caricata e le note dal tempo 0: per una patch che si muove da sola (un Pendolo) è la patch appena aperta, non il punto del giro in cui l'utente l'ha ascoltata. Per questo il giudizio si dà ascoltando il render, non il ricordo del dal vivo.

Le note arrivano solo alle Tastiere: se nessuna Tastiera ha un cavo in uscita, le note non cambiano niente e il momento è quello che la patch fa da sola.

## Il render

Lo stesso `engine.wasm` della pagina, in wasmtime, a 48 kHz come l'AudioContext. La regola che trasforma un momento in campioni sta nei binding del motore, una volta per lingua: `renderMoment` in `engine/bindings/js/piezo_engine.ts` e `render_moment` in `engine/bindings/python/piezo_engine.py`.

- I secondi diventano campioni con `floor(t * 48000 + 0.5)`, la stessa operazione in virgola mobile nelle due lingue.
- Gli eventi si ordinano per campione, a parità di campione prima i rilasci e poi le pressioni (una nota ripetuta riparte), poi per posizione nella lista.
- Gli eventi entrano nella coda del motore blocco per blocco, mai dopo che il blocco che li contiene è stato calcolato, così il risultato non dipende da come si spezza il render. Quando la coda (1024 eventi) è piena si renderizza fino al blocco dell'evento che non ci sta e si riprova; se non ci sta nemmeno così, troppi eventi nello stesso istante, il render si rifiuta (422, "troppe note nello stesso istante").

Il test d'identità `engine/tests/identity/moment.json` (note fuori griglia, note ripetute sullo stesso campione, una raffica che riempie la coda) dà lo stesso hash in Node e in wasmtime, e `backend/tests/test_render_engine.py` verifica che anche il render del backend dia quell'hash. Così l'audio del backend vale come quello che sente l'utente.

Il render è deterministico, quindi ce n'è uno per momento e versione del motore (SHA-256 di `engine.wasm`): rifarlo con lo stesso motore restituisce quello che c'è. Quando il motore cambia, `POST .../render` ne aggiunge uno nuovo e il vecchio resta, perché è l'audio su cui l'utente ha dato il giudizio. Con l'audio si salvano l'hash dei campioni float32 (canale sinistro, poi destro, come i test d'identità) e le feature.

Il render gira in un thread, uno alla volta, così l'unico event loop del backend resta libero: un minuto di audio costa circa mezzo secondo fra render e feature, e meno di 200 MB di memoria al picco.

L'audio si conserva come FLAC stereo a 16 bit in Postgres (`render_audio`), separato dalle misure, e lo copre il backup notturno del database. Un minuto pesa al più qualche MB.

## Feature

Misurate sulla somma dei due canali, in `backend/app/render/` (`features.py` le raccoglie). Ogni valore porta l'unità nel nome o è un rapporto documentato qui. `features.version` (oggi 1) cambia quando un valore cambia significato o calcolo: le feature di una versione vecchia si ricalcolano dall'audio salvato. Niente mappatura su valenza e attivazione: è il lavoro di M6, sopra questi numeri.

- **Livello** (`level`): `rms_dbfs` e `peak_dbfs` in dB rispetto al fondo scala (0 il massimo); `loudest_dbfs`, i 43 ms più forti; `clipped_ratio`, la quota di campioni al fondo scala, dove l'Altoparlante taglia; `sounding_ratio`, la quota di tempo sopra -60 dBFS; `silent` se non c'è niente sopra -60 dBFS.
- **Brillantezza** (`brightness`): `centroid_hz`, il baricentro dello spettro pesato per energia sui frame che suonano (una sinusoide è la sua frequenza, un basso scuro qualche centinaio di Hz); `rolloff_hz`, sotto cui sta l'85% dell'energia.
- **Ruvidità** (`roughness`): `value`, la profondità di modulazione dell'inviluppo fra 20 e 150 Hz, banda critica per banda, pesata per energia (modello di Daniel e Weber, semplificato; `roughness.py`). È il ronzio di parziali che battono: 0 un tono fermo o un tremolo lento, circa 0,15 il rumore bianco, da 0,3 a 0,5 un dente di sega grave o due oscillatori stonati. Si misura solo dove la banda suona stabile, lontano dagli attacchi, che altrimenti sembrerebbero ruvidi. `flatness`, la piattezza spettrale: 0 un tono, 1 il rumore bianco.
- **Attacco** (`attack`): `attack_ms`, la mediana del tempo dal 10% al 90% del picco dopo ogni attacco, al più 1000 ms; `onsets`, quanti suoni partono. Gli attacchi si trovano sull'inviluppo a 5 ms: una salita di almeno 9 dB in 20 ms sopra -60 dBFS.
- **Registro** (`register`): `pitch_hz`, `pitch_midi` e `pitch_name` (C4 è il do centrale, MIDI 60), la mediana dell'altezza dei frame che ne hanno una (YIN, da 30 a 2000 Hz); `low_midi` e `high_midi`, l'80% centrale; `voiced_ratio`, la quota di frame che suonano con un'altezza chiara. Sotto il 20% l'altezza è `null`: accordi e rumori non hanno un'altezza sola.
- **Modo** (`mode`): `tonic` e `mode` (maggiore o minore) del profilo di tonalità di Krumhansl e Kessler più vicino al cromagramma dei picchi spettrali sotto 2000 Hz, pesati per potenza, così le armoniche alte di una nota non inventano accordi; `correlation`, quanto bene torna (sotto 0,6 nessuna tonica); `clarity`, lo scarto fra il modo trovato e l'altro. Sotto 0,05 il modo è `null`: una nota sola o una quinta vuota stanno bene in entrambi.
- **Tempo** (`tempo`): `bpm` dal momento se l'utente l'ha dichiarato (`source` `moment`), altrimenti dal ritmo delle note suonate su una Tastiera collegata (`notes`), altrimenti dagli attacchi nell'audio (`audio`), con l'autocorrelazione degli attacchi fra 40 e 240 BPM e una preferenza per i tempi vicini a 120, come fa chi ascolta quando il battito è ambiguo; `onset_rate_hz`, i suoni che partono al secondo.

Scartata `librosa`: su Python 3.14 si installa, ma porta numba, llvmlite, scipy e scikit-learn (centinaia di MB nell'immagine) e compila al primo uso. Le feature che servono stanno in poche centinaia di righe di numpy, con unità e soglie scritte qui.

## Riaprire la patch di un momento

`POST /api/live/open` con `moment_id` (e `open_patch` con `moment_id` per un client MCP) mette la patch del momento nella patch dal vivo con una modifica `replace_patch`, annullabile come le altre aperture: senza nome, con il titolo del momento, o "Momento del <giorno>" se non ne ha. "Salva come" la fa diventare una patch della libreria.

## Embedding

La colonna dell'embedding CLAP non c'è ancora: la crea la migrazione del modello, che ne fissa la dimensione (un indice pgvector la vuole) e abilita l'estensione `vector`. Il posto è il render, perché l'embedding si calcola sull'audio: dove `ensure_render` (`backend/app/render/service.py`) scrive le feature, o in un passo successivo sull'audio salvato in `render_audio`.

## API della pagina

Sotto `/api/moments`, con il cookie di sessione e il controllo dell'Origin: le richieste non sicure vogliono un corpo JSON, anche `{}` per render e cancellazioni. Errori con `detail` leggibile in italiano.

- `GET /api/moments?limit=&before=`: i momenti, i più recenti prima, con l'ultimo render (feature comprese) e l'ultimo giudizio; `next_before` continua la lista.
- `POST /api/moments`: salva un momento e lo renderizza nella stessa transazione, così ogni momento ha l'audio da ascoltare. Corpo: `notes`, `duration_s` e `tempo_bpm` facoltativi, `title` facoltativo; senza `patch` prende la patch dal vivo com'è ora con il suo documento (con `live_version`, solo se è ancora a quella versione: altrimenti 409), con `patch` la patch inviata, controllata come una patch salvata, e `patch_id` facoltativo. 201 con il momento intero.
- `GET /api/moments/{id}`: il momento con patch, note, render (il più recente prima, `current_engine` dice se è del motore di oggi) e giudizi.
- `PATCH /api/moments/{id}`: `{title}`, `null` lo toglie.
- `DELETE /api/moments/{id}`: cancellazione soft.
- `POST /api/moments/{id}/render`: il render del motore di oggi, 201 se fatto ora, 200 se c'era già.
- `GET /api/moments/{id}/renders/{render_id}/audio`: il FLAC, con `ETag` (l'hash dei campioni) e cache immutabile.
- `POST /api/moments/{id}/annotations`: un giudizio, `{valence, arousal, words, note, render_id}`, almeno uno dei primi quattro; senza `render_id` vale l'ultimo render. Le parole si puliscono (minuscolo, spazi, ripetizioni).
- `DELETE /api/moments/{id}/annotations/{annotation_id}`: cancellazione soft. I giudizi non si modificano: se ne dà uno nuovo.

## Pagina

- **Registrare.** "Registra" nella barra dello spazio di lavoro (e "Registra un momento" nel menu File) accende l'audio se è spento e registra le note suonate con la tastiera del computer o MIDI: un LED rosso e il tempo trascorso, poi "Ferma". Le note contano dalla prima, il silenzio prima non fa parte del momento; una nota ancora tenuta finisce allo stop, un tasto ripremuto mentre è tenuto chiude la nota e ne apre un'altra, come fa la Tastiera; oltre 60 s o 1000 note la registrazione si ferma o le lascia fuori, e lo dice (`frontend/src/features/moments/lib/recorder.ts`). Le note di prova chieste da un client MCP non si registrano.
- **Salvare.** Allo stop un pannello chiede titolo e durata (proposta: fine dell'ultima nota più 2 s, almeno fino all'inizio dell'ultima) e "Salva momento" manda la versione della patch dal vivo alla fine della registrazione (`live_version`): se nel frattempo la patch è cambiata il server risponde 409 e il pannello chiede se salvare comunque la patch di adesso. Una patch senza Tastiera mostra "Cattura" al posto di "Registra" (sempre anche nel menu File, "Cattura alcuni secondi…"): un momento senza note, di quanti secondi si sceglie.
- **Libreria.** "I miei momenti" sta nel menu principale sotto "Le mie patch", a pagine di 20 ("Altri momenti"), ognuno con il tasto per ascoltarlo, data, durata, due o tre parole sulle misure e l'ultimo giudizio, o "da giudicare". Il menu File porta lì.
- **Momento** (`/momenti/<id>`): titolo modificabile, il render con la forma d'onda che si riempie mentre suona e l'avviso su cosa si ascolta (la patch da capo, non il punto del dal vivo), le misure in parole con il numero accanto (la tonalità con la sua chiarezza, "incerta" sotto 0,2), "Rifai il render" quando il render è di un motore precedente, il giudizio e lo storico dei giudizi, "Apri la patch di questo momento" e "Elimina".
- **Ascolto.** Il FLAC si decodifica con un `OfflineAudioContext` (non serve un gesto) e suona nell'AudioContext della pagina, lo stesso del motore, che parte se è spento: il clic su play è il gesto che il browser chiede. Mentre il render suona il motore dal vivo si abbassa a zero, poi torna: si sente solo il momento. Un render alla volta.
- **Giudizio.** Un piano con la valenza in orizzontale (spiacevole, piacevole) e l'attivazione in verticale (calmo, agitato): un clic o un trascinamento mette il punto, le frecce lo spostano (Shift per i centesimi), i giudizi precedenti restano come punti tenui. Le parole diventano chip con la virgola o Invio; una nota libera. Il giudizio porta il `render_id` del render ascoltato; lo storico, il più recente prima, si cancella voce per voce.

## MCP

Tre tool di lettura (`patch:read`), descritti in [mcp](mcp.md) #Tool: `render_patch` renderizza la patch dal vivo con le note scelte dal modello e ne restituisce le misure, senza salvare niente; `list_moments` e `get_moment` leggono i momenti dell'utente con le misure e i giudizi. Un client MCP non salva momenti né giudizi: sono il gesto dell'utente.

## Test

- `engine/tests/identity`: lo stesso momento dà lo stesso hash in Node e in wasmtime, compresa una raffica che riempie la coda del motore.
- `backend/tests/test_render_features.py`: le feature su segnali dalla risposta nota (altezza di una sinusoide, modo di arpeggi maggiori e minori, ruvidità di battimenti e denti di sega, attacco di una rampa, tempo dall'audio, dalle note e dichiarato, silenzio, clipping).
- `backend/tests/test_render_engine.py`: render deterministico, l'hash del backend uguale a quello del binding JavaScript, il FLAC che torna ai campioni, il rifiuto per troppi eventi nello stesso istante.
- `backend/tests/test_moments.py`: l'API su Postgres vero, dal salvataggio all'audio scaricato, i render per versione del motore, i giudizi, la lista a pagine, la proprietà e la validazione.
- `backend/tests/test_mcp_moments.py`: i tool MCP con un token di sola lettura, e `render_patch` che misura come il render di un momento salvato.
- Vitest in `frontend/src/features/moments/lib/`: registrazione delle note (tempi, note tenute e ripremute, limiti), misure in parole, piano del giudizio e chip, forma d'onda.
- `frontend/e2e/moments.spec.ts`: registra tre note, salva, ritrova il momento nella libreria, lo ascolta, lo giudica, cancella un giudizio e riapre la patch; e la cattura di una patch senza Tastiera. Con `PIEZO_SCREENSHOTS=<cartella>` salva un'immagine di ogni passo.
