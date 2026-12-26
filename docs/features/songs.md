# Brani

Stato: M8a realizzato, M8b (P5) con la prima versione della pagina (vedi [ROADMAP](../ROADMAP.md)): un brano si crea, si cambia e si renderizza dai tool MCP, e si scrive e si suona a mano nella pagina. Modello e validazione in `backend/app/songs/schema.py`, battiti in secondi in `timeline.py`, tabelle in `models.py`, render e mix in `render.py`, tool in `backend/app/mcp/song_tools.py`. La pagina lavora sullo stesso documento (#La pagina).

## Il documento

Un brano è un documento JSON con la sua `schema_version` (oggi 1), salvato in `song.document`:

- `tempo_bpm` (da 20 a 400) e `meter` (`beats` e `unit`, come 3/4). Il battito è sempre una semiminima: il metro serve a contare le battute, non cambia la durata di un battito. Un tempo solo per tutto il brano.
- `length_s` fissa la durata in secondi indipendentemente dal tempo e ha precedenza su `length_beats`. Per un video si passa il rapporto fra fotogrammi e fps, senza arrotondare i battiti. A 48 kHz, 654 fotogrammi a 30 fps danno 21,8 s, cioè 1.046.400 campioni per canale. Il motore arrotonda al campione più vicino, a metà verso l'alto. Le note successive restano nel documento.
- Senza `length_s` vale `length_beats`, facoltativa. Se mancano entrambe, il brano dura fino alla fine dell'ultima nota più 2 secondi di coda, come un momento.
- `tracks`, al più 16. Ogni traccia ha un `id` in minuscole ASCII unico nel brano, un `name`, la propria copia della patch (`patch`, intera, con layout) e il legame facoltativo alla patch salvata da cui viene (`source_patch_id`, mai letto per suonare), `gain_db` (da -60 a 12), `pan` (da -1 a 1), `muted`, una curva di livello facoltativa (`level`, P3), le clip, le curve di automazione e gli eventi scena (`scenes`, [scenes](scenes.md) #Brani (S4)).
- Una clip (`start_beat`, `length_beats`, `notes`) tiene note con il battito relativo all'inizio della clip (`beat`, `note`, `velocity`, `length_beats`). Una nota che va oltre la fine della clip viene tagliata lì; una nota che inizia dopo la fine si rifiuta. Con `loop_beats` (P1) le note sono un giro lungo tanto, ripetuto fino alla fine della clip: ogni giro è una clip a sé, che taglia le note tenute oltre la sua fine, e l'ultimo giro lo taglia la fine della clip (`Clip.played` in `backend/app/songs/schema.py`). Una cassa su ogni battito per 24 battute è una nota sola, `loop_beats` 1, `length_beats` 96. Una traccia suona più voci con una Tastiera sola attraverso il Crocevia (`router`, P2), un modulo che lascia passare solo le note di un intervallo: un kit di batteria è una traccia con un Crocevia per tamburo, ciascuno sulla sua nota, e con la Tastiera a più voci i colpi insieme arrivano ognuno al suo tamburo (scheda in `engine/modules/docs/router.md`). Un modulo e non due parametri nuovi della Tastiera: i parametri nuovi avrebbero reso non valide le patch salvate e chiesto una patch v5.
- Una curva (`module`, `param`, `points` in ordine di battito) gira una manopola della patch della traccia: tiene il valore del primo punto dall'inizio del brano, va in linea retta fra due punti, tiene l'ultimo dopo l'ultimo punto; due punti sullo stesso battito sono un salto. Un parametro ha al più una curva.

La traccia ha la sua copia della patch per lo stesso motivo del momento: la patch salvata si sovrascrive, e il brano deve continuare a suonare come è stato scritto.

Limiti: 5 minuti, 20000 note suonate (le ripetizioni dei giri contano), 256 clip e 32 curve per traccia, 2000 punti per curva, note di almeno 5 ms, 200 brani per utente. `song_errors` controlla tutto insieme (patch contro il catalogo, curve contro i parametri e i loro intervalli, id, durata) e restituisce ogni problema in una frase.

## Dai battiti al motore

Ogni traccia diventa un momento lungo quanto il brano (`timeline.py`), e da lì vale la regola dei momenti ([moments](moments.md) #Il render): un battito dura `60 / tempo_bpm` secondi, le note delle clip diventano note in secondi, le curve diventano cambi di parametro a gradini ogni 10 ms lungo le rampe (un solo gradino nei tratti piatti e nei salti), che i moduli ammorbidiscono come una manopola girata a mano. Gli eventi scena diventano scivolamenti con la stessa cadenza ([scenes](scenes.md) #Brani (S4)). La stessa conversione esiste in TypeScript per la pagina (`engine/bindings/js/song.ts`: note, cambi di parametro con le scene, gradini del livello, durata), con i casi condivisi in `contracts/songs/` che girano in Vitest e in pytest: pagina e backend danno al motore gli stessi eventi, numero per numero.

## Mix (P3)

Il mix è la somma delle tracce, ciascuna per il suo guadagno e il suo bilanciamento, con due aggiunte che agiscono sull'audio dopo il motore, come il guadagno (`backend/app/songs/mixing.py`); le tracce separate includono guadagno, bilanciamento e livello.

- **Livello della traccia.** `level` è una curva in dB sopra `gain_db`, da -60 a 12, con le regole delle curve delle manopole: retta fra i punti, il primo valore dall'inizio, l'ultimo dopo la fine, due punti sullo stesso battito per un salto, gradini ogni 10 ms. Il fondo della scala è silenzio, non -60 dB: una traccia che entra o esce è una curva, e `muted` resta il silenziamento di tutta la traccia. I gradini cadono sul campione con lo stesso arrotondamento del motore.
- **Limitatore.** `limiter_db` sul brano (da -12 a 0 dBFS, assente se spento) tiene i picchi del mix sotto quel tetto: guarda 5 ms avanti, decide il guadagno ogni 64 campioni e lo fa tornare in 120 ms. Sotto il tetto non cambia nessun campione. Le misure, il FLAC e l'embedding del mix sono dopo il limitatore.
- **Volume finale.** `loudness_target` sul brano (da -24 a -6 LUFS, assente se spento) porta il mix a quel volume percepito prima del limitatore, che con un obiettivo è sempre acceso (al tetto di `limiter_db`, o a -1 dBFS). Il limitatore toglie un po' di volume: il guadagno si misura di nuovo una volta su quello che ha dato e si corregge, e il mix arriva entro qualche decimo di LU dall'obiettivo. La musica pubblicata sta fra -14 e -9 LUFS.

## Equilibrio del mix

Il report di ogni render del brano dice all'agente se il mix è equilibrato (`backend/app/render/loudness.py`): l'ascolto delle prime bozze, il 4 dicembre 2026, ha trovato bassi che coprivano tutto e mix troppo piani, e l'agente non poteva accorgersene.

- **Volume percepito** in LUFS (ITU-R BS.1770-4: pesatura K, blocchi di 400 ms sovrapposti, soglie a -70 LUFS e 10 LU sotto la media), per il mix e per ogni traccia come si sente nel mix, dopo guadagno, bilanciamento e livello. La pesatura K è applicata come risposta all'impulso lunga un secondo, per convoluzione: lo stesso filtro dello standard, senza un ciclo campione per campione in Python.
- **Bande**: la quota di energia fra 20 Hz e 20 kHz in cinque bande (`bass` sotto 120 Hz, `low_mid` fino a 500, `mid` fino a 2000, `presence` fino a 8000, `air` sopra), per il mix e per ogni traccia.
- **Avvisi** (`balance` sul mix), regole pratiche per la musica elettronica da tarare con i giudizi: `bass_heavy` oltre il 65% sotto i 120 Hz, `dark` sotto il 5% sopra i 500 Hz, `quiet` sotto -16 LUFS, `loud` sopra -7. Ognuno dice cosa fare. Le istruzioni MCP chiedono di bilanciare con il guadagno e i filtri delle tracce finché gli avvisi spariscono, poi di dare al brano un `loudness_target`.
- La pagina suona il brano senza volume finale né limitatore: per il volume fa fede il render.

## Il render

`render_song` renderizza la versione corrente del brano: ogni traccia non muta su un motore suo, dall'inizio alla fine, poi la somma nel mix in float32, nell'ordine delle tracce, ognuna scalata per guadagno e bilanciamento:

```
sinistra = 10^(gain_db / 20) * min(1, 1 - pan)
destra   = 10^(gain_db / 20) * min(1, 1 + pan)
```

È un bilanciamento, non una legge di panoramica: le tracce sono già stereo, e a pan 0 e 0 dB arrivano al mix intatte, così un brano di una traccia suona come quella traccia. Senza `limiter_db` né `loudness_target` il mix non ha limitatore (#Mix (P3)): se satura, le misure lo dicono (`clipped_ratio` e la frase di `hearing`) e il FLAC taglia a fondo scala.

Il motore in wasmtime renderizza le patch polifoniche circa in tempo reale (un pad con riverbero: 16,7 s per 19,8 s di audio su un Mac), quindi un brano lungo chiede minuti. Il render è un lavoro del processo, in background:

- `render_song` crea una riga `song_render` con una copia del documento (il brano può cambiare mentre si renderizza), avvia il lavoro e aspetta al più `wait_s` secondi (20 se manca, al più 50); se non ha finito risponde con lo stato e l'avanzamento, e `get_song_render` lo segue con la stessa attesa.
- Stati: `queued`, `rendering` (con `progress` da 0 a 1, una traccia alla volta più il mix), `done`, `failed` (con il motivo in italiano: brano senza note e senza durata, tutte le tracce mute, motore cambiato a metà, riavvio del server).
- Le tracce passano dal lucchetto dei render, una alla volta, come i momenti: fra una traccia e l'altra un render di un momento può passare avanti.
- Un render per versione del brano, motore, modalità loop e tracce separate: chiederlo di nuovo restituisce lo stesso (anche mentre gira). Al più 3 render in attesa o in corso per utente.
- Conservato: un render giudicato dall'utente non scade più, lui e il FLAC del suo mix ([drafts](drafts.md) #Brani giudicabili (G3)). Il link pubblico scade comunque dopo un giorno. Se il link o una delle tracce richieste è scaduto, una nuova richiesta produce un altro render. Ogni render finito porta l'embedding CLAP del mix, e il brano tiene quello del suo render più recente.
- A lavoro finito il report dà i link al FLAC e al WAV del mix e, con `stems`, allo ZIP e a ogni traccia (`audio_file`, [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #audio_file), l'hash dei campioni di ognuno, tutte le misure del mix e le misure principali di ogni traccia. Nel tempo ([moments](moments.md) #Misure nel tempo): il mix ha un punto per battuta (`curve`, con battito e numero di battuta contati da 1) e gli istanti degli attacchi, ogni traccia il suo livello per battuta (`levels_dbfs`). L'equilibrio (#Equilibrio del mix): `loudness_lufs` e `bands` per il mix e per ogni traccia, `balance` con gli avvisi sul mix. `render_song` e `get_song_render` con `window` (`start_beat`, `end_beat`) misurano anche un tratto del mix da solo, decodificato dal FLAC finché il file non scade; `get_song_render` con `cues` confronta gli attacchi del mix con i cue di un video ([drafts](drafts.md) #Ponte con Motio (M1)). Render e file scadono dopo 24 ore e si cancellano davvero: sono rifacibili bit per bit dal documento con lo stesso motore.
- Il backend è un processo solo: i lavori vivono in `app.state`, e all'avvio i render rimasti in attesa o in corso diventano `failed` (`fail_interrupted`).

### Formati e loop

- `mix.audio` è il FLAC stereo a 16 bit usato anche per l'ascolto e per CLAP. `wav_url` è il WAV PCM a 24 bit. Entrambi a 48 kHz, codificati separatamente dai campioni float32 dopo il volume finale e il limitatore. Il FLAC a 16 bit dei vecchi render non contiene la precisione necessaria per il WAV. Per questo si conservano i due file del mix e si rifà il render quando manca il WAV. `frames` conta i campioni per canale.
- Con `stems: true`, `stems_zip_url` scarica le tracce attive in ordine, numerate, ciascuna in WAV stereo float32 a 48 kHz dal campione zero alla fine del brano. Sommandole in ordine in float32, senza altri guadagni, si ottiene esattamente il mix prima del volume finale e del limitatore, anche con picchi sopra lo zero dBFS. Gli hash e le misure delle tracce si riferiscono a questi campioni. Lo ZIP si prepara su richiesta su disco temporaneo, una traccia alla volta, con un token distinto da quello del mix. La quota di 1 GiB comprende le due copie del mix e le tracce temporanee, che occupano circa 23 MB al minuto ciascuna. I link scadono insieme, anche se il mix viene conservato.
- Con `loop: true` il motore rilascia le note tenute al taglio e continua per altri due secondi al massimo, senza superare un giro. Per ogni traccia somma la coda all'inizio mantenendo l'ultimo livello, con una sfumatura a coseno sul primo millisecondo dell'attacco e sugli ultimi 50 ms della coda. Anche il limitatore guarda oltre il punto di giunzione. Il file ha lo stesso numero di campioni della versione normale. Per ripetere una battuta precisa conviene fissarne la durata, altrimenti restano i due secondi della durata automatica.

## Tool MCP

Lettura (`patch:read`): `list_songs` (con l'ultimo giudizio), `get_song` (every track in short, the warnings, the judgments; with `track_id` one track whole, with `include_patches` the whole document), `search_songs` (per descrizione o per somiglianza a un altro brano, sull'embedding del mix), `render_song`, `get_song_render`. Scrittura (`patch:write`): `create_song` (titolo, tempo, metro, durata, limitatore, volume finale e tutte le tracce in una chiamata), `update_song` (titolo, tempo, metro, durata, limitatore, volume finale; `length_beats` 0 torna alla durata automatica, `no_limiter` e `no_loudness_target` li spengono), `set_track` (un id nuovo aggiunge la traccia, uno esistente cambia solo i campi passati; clip, curve ed eventi scena si sostituiscono interi), `remove_track`, `delete_song` (soft delete). What a track plays comes from one of four sources: `voice` (a voice by its id, a factory one too, with `polyphony` and `knobs`; [subpatch](subpatch.md) #Factory voices), `patch` as JSON (completed as in `render_patch`), `patch_id` (a saved patch) or `from_live` (the live patch as it is now). `length_s` in `create_song` and `update_song` is the exact length for a picture; 0 takes it away, and so does a new `length_beats`. Ogni cambio rilegge il brano intero e lo rivalida: se non va, non cambia niente e l'errore elenca i problemi. `expected_version` rifiuta il cambio se il brano non è più alla versione letta.

Answers are short, because a model pays for every line it reads: a change returns the song's head and the one track it touched, a render its loudness, bands and balance warnings, and `detail` adds everything measured. `warnings` (`arrangement_warnings` in `backend/app/songs/instrument.py`) say what would be lost in silence: more notes at once than the keyboard's voices, notes outside the range a factory voice is made for.

I cambi di un brano non hanno annulla né cronologia, a differenza della patch dal vivo: i tool che sostituiscono (`update_song`, `set_track`, `remove_track`, `delete_song`) sono dichiarati distruttivi, così un client può chiedere conferma. I brani non toccano mai la patch dal vivo.

## API della pagina

Sotto `/api/songs`, con il cookie di sessione e il controllo dell'Origin (`backend/app/songs/router.py`). I brani li scrivono i client MCP e la pagina, che li elenca, li scrive a mano, ascolta i mix e registra i giudizi.

- `GET /api/songs`: i brani, l'ultimo cambiato prima, ognuno con tempo, metro, durata, tracce, l'ultimo render che si può ascoltare (misure, curva per battuta, `audio_url`, `kept`) e l'ultimo giudizio.
- `GET /api/songs/{id}`: lo stesso, con le tracce (senza patch), i render ascoltabili (al più 10) e tutti i giudizi.
- `POST /api/songs/{id}/renders` avvia o recupera il render di `expected_version`, con `loop` e `stems` facoltativi. Se la versione è cambiata risponde 409, oltre tre lavori in corso 429.
- `GET /api/songs/{id}/renders?loop=false` recupera l'ultimo lavoro della modalità indicata o null. `GET /api/songs/{id}/renders/{render_id}` segue quello specifico. Entrambi riportano stato, avanzamento, eventuale errore, versione del render e versione corrente, disponibilità e scadenza dei file, senza token pubblici.
- `GET /api/songs/{id}/renders/{render_id}/download/{formato}` scarica `wav`, `flac` o `stems.zip` con la sessione del proprietario. Un render conservato resta scaricabile anche dopo la scadenza dei link MCP, con le sole tracce separate che scadono comunque.
- `GET /api/songs/{id}/renders/{render_id}/audio`: il FLAC del mix; 404 se il render è scaduto, 409 se non è finito.
- `POST /api/songs/{id}/renders/{render_id}/annotations`: un giudizio come quello dei momenti; conserva il render. 422 per un giudizio vuoto, 409 oltre i 400 render conservati.
- `POST /api/songs` (`title`, `document` facoltativo): un brano nuovo, vuoto se non porta un documento; 409 oltre i 200 brani.
- `GET /api/songs/{id}/document`: il brano intero, le patch portate allo schema di adesso, con la versione.
- `PUT /api/songs/{id}/document` (`document`, `expected_version`, `title` facoltativo): salva il documento intero sopra la versione letta; 409 se nel frattempo è cambiato (un agente, un'altra pagina), 422 con ogni problema se non è valido.
- `DELETE /api/songs/{id}`: cancellazione soft, come `delete_song`.
- `DELETE /api/songs/{id}/annotations/{annotation_id}`: cancellazione soft; il render resta conservato.
- `GET /api/songs/{id}/similar?limit=`: gli altri brani che suonano più come questo; 409 se il brano non ha ancora un embedding.

## La pagina (P5)

Una funzione spegnibile in `FEATURES` ("Brani"). Nella home la sezione Brani elenca i brani e ne apre uno nuovo; `/brani/<id>` è la schermata del brano (`frontend/src/features/songs/`).

- **Timeline.** Una riga per traccia sotto il righello delle battute: le clip con le loro note (le ripetizioni dei giri comprese), le curve delle manopole e del livello, gli eventi scena; il nome, Muto e Togli a sinistra. Un clic in una riga crea una clip di una battuta dall'inizio della battuta cliccata (o apre quella che c'è), un clic su una clip apre il piano roll. "Aggiungi traccia" copia una patch salvata, con il legame (`source_patch_id`), come `set_track` con `patch_id`.
- **Piano roll.** Due ottave su una griglia di sedicesimi: un clic su un passo mette una nota lunga un passo o la toglie se ne inizia una lì. Accanto, la lunghezza della clip in battute, il giro (`loop_beats`) ed Elimina. Le modifiche sono funzioni pure sul documento (`lib/edit.ts`), salvate subito una dopo l'altra, ciascuna sulla versione della precedente: un rifiuto (un agente ha cambiato il brano, un documento non valido) ferma i salvataggi e propone di ricaricare.
- **Suonare.** Il brano suona nella pagina con lo stesso motore: un worklet a parte (`frontend/src/audio/song-worklet.ts`) tiene un motore per traccia e gli passa note e cambi di parametro blocco per blocco come `renderMoment`, dagli stessi eventi del backend (`engine/bindings/js/song.ts`): ogni traccia suona campione per campione come nel render, e un test lo verifica sui casi condivisi. Poi somma le tracce per guadagno, bilanciamento e gradini del livello; il limitatore non c'è, per i picchi fa fede il render. Mentre il brano suona la patch dal vivo sfuma; suona dall'inizio.
- **Quante tracce.** Misurato con `experiments/song-load/measure.ts`: la traccia più pesante di Berlin minimal costa l'1,2% del tempo reale su un Mac con Apple Silicon, sedici tracce il 19,5%. Un motore per traccia regge il massimo di 16 tracce.
- **Esporta audio.** La pagina del brano e ogni scheda delle bozze permettono di avviare un render sul server, anche in loop e con le tracce separate. La pagina aspetta la fine dei salvataggi, indica coda, avanzamento o motivo del fallimento e recupera il lavoro più recente della modalità scelta quando si riapre. A lavoro finito permette di ascoltare il mix con il volume finale e il limitatore e di scaricarlo insieme alle eventuali tracce. Se il brano cambia, indica la versione del render e nasconde i download superati. I file passano dalla sessione dell'utente.
- Non c'è ancora (in [BACKLOG](../BACKLOG.md)): suonare da una battuta, trascinare clip e note, scrivere curve, livello e scene a mano.

## Test

`backend/tests/test_song_taste.py`: con Postgres e CLAP veri, l'embedding del render e del brano, l'API della pagina (lista, ascolto, giudizio, render conservato dopo la scadenza degli altri, somiglianza, cancellazione), i giudizi letti dall'MCP e `search_songs`, `embed-missing` sui brani renderizzati senza il modello.

`backend/tests/test_songs.py`: clip in secondi tagliate alla fine, giri ripetuti tagliati al giro e alla clip (e un giro renderizzato identico alle stesse note scritte per esteso), in `test_song_page_api.py` il documento creato, letto e salvato dalla pagina con conflitti ed errori, in `test_loudness.py` il volume percepito contro il tono di riferimento dello standard, le bande, gli avvisi e il volume finale sotto il tetto, e in `test_song_mixing.py` la curva di livello (sfumata fino al silenzio, salto), il limitatore (picchi sotto il tetto, niente di cambiato sotto), un agente che sfuma una traccia e limita il mix, e uno che legge gli avvisi di un basso troppo forte e porta il mix al suo volume, gradini, salti e tenute delle curve, la legge del mix, gli errori del documento; con Postgres e token veri un agente crea un brano da una patch in JSON e una salvata, lo renderizza con le tracce separate (il FLAC è la somma delle tracce scaricate entro i passi dei 16 bit), ritrova lo stesso render, cambia una traccia con e senza `expected_version`, la silenzia e rifà il render, cambia tempo e titolo, toglie una traccia e cancella il brano; un brano che non può suonare fallisce col motivo; leggere e renderizzare bastano con `patch:read`; un riavvio fa fallire i render interrotti.

`backend/tests/test_song_exports.py` verifica il WAV a 24 bit, la somma esatta delle tracce nello ZIP, la continuità del loop e l'energia della coda al primo attacco.

Pagina: `frontend/src/features/songs/lib/edit.test.ts` (tracce, clip, note, lunghezze e giri), `song-player.test.ts` (ogni caso di `contracts/songs` suonato dal worklet identico a `renderMoment`, il mix per guadagno, bilanciamento e livello, le tracce mute fuori) e l'E2E `frontend/e2e/songs.spec.ts`: un brano nuovo, una traccia da una patch salvata, una clip, quattro note, suonato e fermato, ritrovato dopo il ricarico.

La pagina verifica con Vitest gli stati del render e la scadenza separata delle tracce. Con Playwright `song-export.spec.ts` prova ascolto, download dei tre formati e loop, poi modifica il tempo e verifica che spariscano i download superati. `drafts.spec.ts` avvia il render di una bozza senza audio.
