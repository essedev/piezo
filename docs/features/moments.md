# Momenti, render e feature

Stato: realizzato in M5 (vedi [ROADMAP](../ROADMAP.md)). Codice in `backend/app/moments/` (momenti, giudizi e ricerca), `backend/app/render/` (render, audio, feature ed embedding), `backend/app/clap/` (il modello CLAP), `backend/app/mcp/moment_tools.py` e, nella pagina, `frontend/src/features/moments/`; tabelle in [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #moment. Il perché delle scelte di fondo è in [ARCHITECTURE](../ARCHITECTURE.md) #Decisioni chiave.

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
- Oltre alle note, un render può ricevere cambi di parametro (`time_s`, `module`, `param`, `value`): l'automazione di `render_patch` e delle tracce di un brano ([songs](songs.md)). Ogni cambio è un gradino, che il modulo ammorbidisce come quando si gira la manopola.
- Gli eventi si ordinano per campione; a parità di campione prima i cambi di parametro, poi i rilasci e poi le pressioni (una nota ripetuta riparte, sui valori nuovi); poi per posizione nella loro lista.
- Gli eventi entrano nella coda del motore blocco per blocco, mai dopo che il blocco che li contiene è stato calcolato, così il risultato non dipende da come si spezza il render. Quando la coda (1024 eventi) è piena si renderizza fino al blocco dell'evento che non ci sta e si riprova; se non ci sta nemmeno così, troppi eventi nello stesso istante, il render si rifiuta (422, "troppe note nello stesso istante").

Il test d'identità `engine/tests/identity/moment.json` (note fuori griglia, note ripetute sullo stesso campione, una raffica che riempie la coda, un cambio di parametro sul campione di una nota e una rampa) dà lo stesso hash in Node e in wasmtime, e `backend/tests/test_render_engine.py` verifica che anche il render del backend dia quell'hash. Così l'audio del backend vale come quello che sente l'utente.

Il render è deterministico, quindi ce n'è uno per momento e versione del motore (SHA-256 di `engine.wasm`): rifarlo con lo stesso motore restituisce quello che c'è. Quando il motore cambia, `POST .../render` ne aggiunge uno nuovo e il vecchio resta, perché è l'audio su cui l'utente ha dato il giudizio. Con l'audio si salvano l'hash dei campioni float32 (canale sinistro, poi destro, come i test d'identità) e le feature.

Il render gira in un thread, uno alla volta, così l'unico event loop del backend resta libero: un minuto di audio costa circa mezzo secondo fra render e feature, e meno di 200 MB di memoria al picco.

L'audio si conserva come FLAC stereo a 16 bit in Postgres (`render_audio`), separato dalle misure, e lo copre il backup notturno del database. Un minuto pesa al più qualche MB.

## Feature

Misurate sulla somma dei due canali, in `backend/app/render/` (`features.py` le raccoglie). Ogni valore porta l'unità nel nome o è un rapporto documentato qui. `features.version` (oggi 2) cambia quando un valore cambia significato o calcolo: le feature di una versione vecchia si ricalcolano dall'audio salvato con `python -m app.render.cli refresh-features` (in produzione `make terra-refresh-features`), sul FLAC a 16 bit, quindi con scarti di arrotondamento rispetto al render in float. Niente mappatura su valenza e attivazione: è lavoro aperto, sopra questi numeri ([BACKLOG](../BACKLOG.md) #Emozioni).

- **Livello** (`level`): `rms_dbfs` e `peak_dbfs` in dB rispetto al fondo scala (0 il massimo); `loudest_dbfs`, i 43 ms più forti; `clipped_ratio`, la quota di campioni al fondo scala, dove l'Altoparlante taglia; `sounding_ratio`, la quota di tempo sopra -60 dBFS; `silent` se non c'è niente sopra -60 dBFS.
- **Brillantezza** (`brightness`): `centroid_hz`, il baricentro dello spettro pesato per energia sui frame che suonano (una sinusoide è la sua frequenza, un basso scuro qualche centinaio di Hz); `rolloff_hz`, sotto cui sta l'85% dell'energia.
- **Ruvidità** (`roughness`): `value`, la profondità di modulazione dell'inviluppo fra 20 e 150 Hz, banda critica per banda, pesata per energia (modello di Daniel e Weber, semplificato; `roughness.py`). È il ronzio di parziali che battono: 0 un tono fermo o un tremolo lento, circa 0,15 il rumore bianco, da 0,3 a 0,5 un dente di sega grave o due oscillatori stonati. Si misura solo dove la banda suona stabile, lontano dagli attacchi, che altrimenti sembrerebbero ruvidi. `flatness`, la piattezza spettrale: 0 un tono, 1 il rumore bianco.
- **Attacco** (`attack`): `attack_ms`, la mediana del tempo dal 10% al 90% del picco dopo ogni attacco, al più 1000 ms; `onsets`, quanti suoni partono; `onset_times_s` (dalla versione 2), quando parte ognuno, in secondi dall'inizio del render, al più 5000. Gli attacchi si trovano sull'inviluppo a 5 ms: una salita di almeno 9 dB in 20 ms sopra -60 dBFS, e l'istante è il primo passo della salita già 3 dB sopra il livello di prima, quindi entro 5 ms dall'attacco vero. Prima del render c'è silenzio: un suono che parte al primo campione è un attacco (nella versione 1 no, e l'istante cadeva fino a 20 ms prima).
- **Registro** (`register`): `pitch_hz`, `pitch_midi` e `pitch_name` (C4 è il do centrale, MIDI 60), la mediana dell'altezza dei frame che ne hanno una (YIN, da 30 a 2000 Hz); `low_midi` e `high_midi`, l'80% centrale; `voiced_ratio`, la quota di frame che suonano con un'altezza chiara. Sotto il 20% l'altezza è `null`: accordi e rumori non hanno un'altezza sola.
- **Modo** (`mode`): `tonic` e `mode` (maggiore o minore) del profilo di tonalità di Krumhansl e Kessler più vicino al cromagramma dei picchi spettrali sotto 2000 Hz, pesati per potenza, così le armoniche alte di una nota non inventano accordi; `correlation`, quanto bene torna (sotto 0,6 nessuna tonica); `clarity`, lo scarto fra il modo trovato e l'altro. Sotto 0,05 il modo è `null`: una nota sola o una quinta vuota stanno bene in entrambi.
- **Tempo** (`tempo`): `bpm` dal momento se l'utente l'ha dichiarato (`source` `moment`), altrimenti dal ritmo delle note suonate su una Tastiera collegata (`notes`), altrimenti dagli attacchi nell'audio (`audio`), con l'autocorrelazione degli attacchi fra 40 e 240 BPM e una preferenza per i tempi vicini a 120, come fa chi ascolta quando il battito è ambiguo; `onset_rate_hz`, i suoni che partono al secondo.

Scartata `librosa`: su Python 3.14 si installa, ma porta numba, llvmlite, scipy e scikit-learn (centinaia di MB nell'immagine) e compila al primo uso. Le feature che servono stanno in poche centinaia di righe di numpy, con unità e soglie scritte qui.

## Misure nel tempo

Un numero solo per tutto il render non dice dove una struttura cede, né se un attacco cade su un cue. `backend/app/render/curve.py` taglia un render in segmenti (secondi, battiti o battute) e dà per ognuno `rms_dbfs`, `peak_dbfs`, `centroid_hz` (nullo se il segmento tace; solo i frame da 43 ms che stanno tutti nel segmento, così un suono accanto non lo colora) e `onsets`; misura anche una finestra da sola, con tutte le feature, come se fosse il render intero, tenendo gli istanti degli attacchi sull'orologio del render. Al più 2400 segmenti, ognuno di almeno 50 ms. Lo usano `render_patch` ([mcp](mcp.md) #Tool) e i render dei brani ([songs](songs.md) #Il render).

## Riaprire la patch di un momento

`POST /api/live/open` con `moment_id` (e `open_patch` con `moment_id` per un client MCP) mette la patch del momento nella patch dal vivo con una modifica `replace_patch`, annullabile come le altre aperture: senza nome, con il titolo del momento, o "Momento del <giorno>" se non ne ha. "Salva come" la fa diventare una patch della libreria.

## Embedding

Ogni render porta l'embedding CLAP del suo audio: 512 numeri di lunghezza 1, nello stesso spazio degli embedding delle descrizioni, così il coseno dice quanto una descrizione si adatta a un suono, o quanto due suoni si somigliano. Il modello è `laion/clap-htsat-unfused` in ONNX, eseguito con onnxruntime; perché questo e non altri, con le misure, in [ARCHITECTURE](../ARCHITECTURE.md) #Decisioni chiave. Codice in `backend/app/clap/` (log-mel ed encoder), `backend/app/render/embedding.py` (calcolo sul render e ricalcolo), `backend/app/moments/search.py` (ricerca).

- **Cosa entra nel modello.** L'audio salvato, cioè il FLAC a 16 bit decodificato, con i due canali sommati: l'embedding calcolato quando nasce il render e quello ricalcolato dopo dall'audio sono lo stesso vettore. Il render è già a 48 kHz, la frequenza di CLAP. Fino a 10 s il suono si ripete intero finché ci sta, poi silenzio, come nell'addestramento; oltre, si taglia nel numero minimo di finestre piene da 10 s che lo coprono, distribuite uniformemente (si sovrappongono un po'), e la media dei loro embedding torna a lunghezza 1. Niente ritaglio casuale come in transformers: lo stesso audio dà sempre lo stesso vettore.
- **Quando.** In `ensure_render`, subito dopo il render, nello stesso thread di lavoro uno alla volta: circa 0,2 s per un minuto di audio. Il modello si carica al primo uso (un paio di secondi) e resta in memoria, circa 700 MB.
- **Senza modello.** Se i file mancano o non si caricano, il render si salva lo stesso con l'embedding nullo, e il log dice perché e cosa fare (`make clap`). Il backend tenta il caricamento una volta sola: dopo aver messo i file serve un riavvio. `python -m app.render.cli embed-missing` (in produzione `make terra-embed-missing`) calcola l'embedding dei render che non l'hanno o che l'hanno di un altro modello, compresi i mix dei render di brano che hanno ancora il loro file.
- **Quale modello.** Accanto al vettore c'è `embedding_model` (`app.clap.EMBEDDING_MODEL`: checkpoint, revisione e versione dell'esportazione). La ricerca confronta solo vettori del modello di oggi; quando il modello o la finestratura cambiano, la versione sale ed `embed-missing` rifà i vecchi.
- **Il suono di un momento.** Il render più recente che ha un embedding del modello di oggi.
- **Lingua.** CLAP è addestrato su didascalie inglesi: sui dieci suoni della prova trova il suono giusto per 9 descrizioni inglesi su 10 e per 2 italiane su 10. Le descrizioni vanno scritte in inglese: i tool MCP lo chiedono al modello, che traduce le parole dell'utente.
- **Scala.** Il risultato riporta la similarità (1 meno la distanza coseno). Fra una descrizione e un suono, misurato sui suoni della prova: le coppie giuste stanno fra 0,2 e 0,7 (media 0,48), quelle sbagliate intorno a 0,12 (90% sotto 0,3). Conta il confronto fra valori, più del valore da solo.

**Il modello in sviluppo e in produzione.** I pesi non stanno in git. `make clap` lancia `backend/scripts/export_clap.py`, uno script con le sue dipendenze (torch per CPU, transformers, onnx) che gira in un ambiente suo: scarica il checkpoint alla revisione fissata, controlla lo sha256 di ogni file, esporta i due rami in ONNX fp32 e confronta la pipeline del backend con transformers su torch prima di mettere i file in `backend/models/clap/` (coseno almeno 1 - 1e-5, misurato 1 - 1e-7). Se l'esportazione c'è già e torna con il codice, `make clap` non fa niente; `make dev-be` e `make test-backend` lo chiamano. In produzione lo stesso script gira in uno stage del Dockerfile e l'immagine porta solo i file ONNX, in un layer a parte. Gli embedding di riferimento di torch per i test stanno in `backend/tests/data/clap_reference.json`: li riscrive `export_clap.py --reference`.

## Ricerca

La ricerca legge solo i momenti dell'utente, non cancellati, con una scansione esatta: a questi volumi costa pochi millisecondi e non perde risultati ([DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #render). Per descrizione serve il modello (il testo diventa un embedding); per somiglianza a un momento bastano i vettori nel database. Le route stanno in `backend/app/moments/search_router.py`, incluso prima delle altre route dei momenti, così `search` non viene letto come un id. La pagina non le usa ancora.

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
- `GET /api/moments/search?text=&limit=`: i momenti il cui suono si adatta meglio alla descrizione (al più 500 caratteri, in inglese), i più vicini prima. Ogni risultato ha il momento come nella lista, il render confrontato, `distance` (coseno, da 0 a 2) e `similarity`; con i risultati arrivano il modello e la scala. 503 senza il modello CLAP.
- `GET /api/moments/{id}/similar?limit=`: gli altri momenti che suonano più come questo, nella stessa forma. 409 se nessun render del momento ha ancora un embedding.

## Pagina

- **Registrare.** "Registra" nella barra dello spazio di lavoro (e "Registra un momento" nel menu File) accende l'audio se è spento e registra le note suonate con la tastiera del computer o MIDI: un LED rosso e il tempo trascorso, poi "Ferma". Le note contano dalla prima, il silenzio prima non fa parte del momento; una nota ancora tenuta finisce allo stop, un tasto ripremuto mentre è tenuto chiude la nota e ne apre un'altra, come fa la Tastiera; oltre 60 s o 1000 note la registrazione si ferma o le lascia fuori, e lo dice (`frontend/src/features/moments/lib/recorder.ts`). Le note di prova chieste da un client MCP non si registrano.
- **Salvare.** Allo stop un pannello chiede titolo e durata (proposta: fine dell'ultima nota più 2 s, almeno fino all'inizio dell'ultima) e "Salva momento" manda la versione della patch dal vivo alla fine della registrazione (`live_version`): se nel frattempo la patch è cambiata il server risponde 409 e il pannello chiede se salvare comunque la patch di adesso. Una patch senza Tastiera mostra "Cattura" al posto di "Registra" (sempre anche nel menu File, "Cattura alcuni secondi…"): un momento senza note, di quanti secondi si sceglie.
- **Libreria.** "I miei momenti" sta nel menu principale sotto "Le mie patch", a pagine di 20 ("Altri momenti"), ognuno con il tasto per ascoltarlo, data, durata, due o tre parole sulle misure e l'ultimo giudizio, o "da giudicare". Il menu File porta lì.
- **Momento** (`/momenti/<id>`): titolo modificabile, il render con la forma d'onda che si riempie mentre suona e l'avviso su cosa si ascolta (la patch da capo, non il punto del dal vivo), le misure in parole con il numero accanto (la tonalità con la sua chiarezza, "incerta" sotto 0,2), "Rifai il render" quando il render è di un motore precedente, il giudizio e lo storico dei giudizi, "Apri la patch di questo momento" e "Elimina".
- **Ascolto.** Il FLAC si decodifica con un `OfflineAudioContext` (non serve un gesto) e suona nell'AudioContext della pagina, lo stesso del motore, che parte se è spento: il clic su play è il gesto che il browser chiede. Mentre il render suona il motore dal vivo si abbassa a zero, poi torna: si sente solo il momento. Un render alla volta.
- **Giudizio.** Un piano con la valenza in orizzontale (spiacevole, piacevole) e l'attivazione in verticale (calmo, agitato): un clic o un trascinamento mette il punto, le frecce lo spostano (Shift per i centesimi), i giudizi precedenti restano come punti tenui. Le parole diventano chip con la virgola o Invio; una nota libera. Il giudizio porta il `render_id` del render ascoltato; lo storico, il più recente prima, si cancella voce per voce.

## MCP

Quattro tool di lettura (`patch:read`), descritti in [mcp](mcp.md) #Tool: `render_patch` renderizza la patch dal vivo con le note scelte dal modello e ne restituisce le misure, senza salvare niente, e con `intent` la similarità CLAP fra il render e una descrizione; `list_moments` e `get_moment` leggono i momenti dell'utente con le misure e i giudizi; `search_moments` li cerca per descrizione. Un client MCP non salva momenti né giudizi: sono il gesto dell'utente.

## Test

- `engine/tests/identity`: lo stesso momento dà lo stesso hash in Node e in wasmtime, compresa una raffica che riempie la coda del motore.
- `backend/tests/test_render_features.py`: le feature su segnali dalla risposta nota (altezza di una sinusoide, modo di arpeggi maggiori e minori, ruvidità di battimenti e denti di sega, attacco di una rampa, tempo dall'audio, dalle note e dichiarato, silenzio, clipping).
- `backend/tests/test_render_engine.py`: render deterministico, l'hash del backend uguale a quello del binding JavaScript, il FLAC che torna ai campioni, il rifiuto per troppi eventi nello stesso istante.
- `backend/tests/test_moments.py`: l'API su Postgres vero, dal salvataggio all'audio scaricato, i render per versione del motore, i giudizi, la lista a pagine, la proprietà e la validazione.
- `backend/tests/test_mcp_moments.py`: i tool MCP con un token di sola lettura, e `render_patch` che misura come il render di un momento salvato.
- `backend/tests/test_clap.py`: il modello installato contro gli embedding di torch (segnali più corti di una finestra e uno da tre finestre, descrizioni da sole e in gruppo), la lunghezza 1, le finestre, "white noise" più vicino al rumore che alla sinusoide e "a pure clean sine tone" il contrario.
- `backend/tests/test_moment_search.py`: l'embedding salvato con il render e uguale a quello ricalcolato dal FLAC, la ricerca per descrizione e per somiglianza solo sui momenti dell'utente e non cancellati (un bordone e un arpeggio costruiti col motore), il backend senza modello (momento salvato, 503, log), `embed-missing` sui render senza embedding o di un altro modello, `search_moments` e `intent` in MCP. Col modello vero e senza marker: tutto il file gira in pochi secondi.
- Vitest in `frontend/src/features/moments/lib/`: registrazione delle note (tempi, note tenute e ripremute, limiti), misure in parole, piano del giudizio e chip, forma d'onda.
- `frontend/e2e/moments.spec.ts`: registra tre note, salva, ritrova il momento nella libreria, lo ascolta, lo giudica, cancella un giudizio e riapre la patch; e la cattura di una patch senza Tastiera. Con `PIEZO_SCREENSHOTS=<cartella>` salva un'immagine di ogni passo.

## Prova a mano

Quello che i test non coprono: una tastiera MIDI vera, l'orecchio sul render, il modello CLAP e la memoria nell'immagine di produzione. Si fa su https://synth.esse.dev dopo il deploy, con Chrome.

1. **Deploy.** `make terra-logs`: le migrazioni arrivano all'embedding CLAP e il backend parte senza avvisi sul modello. Dopo i primi render, `ssh terra docker stats --no-stream` mostra il backend sotto i 2 GB.
2. **Registrare.** Con una tastiera MIDI collegata il punto dell'audio è verde. "Registra", qualche frase con note tenute e ripremute, "Ferma", un titolo, "Salva momento": il momento compare in "I miei momenti".
3. **Ascoltare.** Nella pagina del momento il render suona come quello che si è suonato, a parte la partenza da capo: timbro, tempi delle note, niente scatti o tagli, e il motore dal vivo torna dopo. Le misure in parole sono plausibili (registro, tonalità, attacco).
4. **Giudicare.** Un punto sul piano, due parole, una nota; ricaricata la pagina il giudizio c'è, e se ne cancella uno.
5. **Catturare e riaprire.** "Cattura" su una demo che si muove da sola; "Apri la patch di questo momento" apre una patch senza nome col titolo del momento, e Cmd+Z torna indietro.
6. **Cercare.** Nella stessa scheda, `https://synth.esse.dev/api/moments/search?text=<descrizione in inglese>` mette in cima il momento giusto, e `/api/moments/<id>/similar` restituisce gli altri.
7. **Con Claude Code** (vedi [mcp](mcp.md) #Collegare un client): chiedere un suono descritto a parole. Claude usa `render_patch` con `intent`, legge misure e similarità e corregge; `search_moments` e `list_moments` trovano i momenti registrati, con i giudizi.
8. **Embedding mancanti.** `make terra-embed-missing` non trova render da completare.
