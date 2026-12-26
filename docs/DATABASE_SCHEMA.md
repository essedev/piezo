# Database Schema

`user`, `live_patch`, `patch_change` e `patch` esistono dalla prima migrazione (M3), `web_session` e `login_attempt` dalla seconda, le pile di annulla in `patch_change` dalla terza, le tabelle `oauth_*` dalla quarta (M4), la quinta riscrive i dati per la patch v2 (vedi Versione della patch), la sesta aggiunge il documento della patch dal vivo e la nota delle modifiche, la settima `moment`, `render`, `render_audio` e `annotation` (M5), l'ottava il titolo di una patch senza nome (`live_patch.title`), la nona l'estensione `vector` e l'embedding CLAP dei render (`render.audio_embedding`, `render.embedding_model`), la decima riscrive i dati per la patch v3; le altre tabelle sono ancora una bozza e si consolidano con la milestone che le usa. Ogni entità dell'utente porta `user_id`: oggi l'utente è uno, ma il modello è già per più utenti. I modelli SQLAlchemy stanno in `backend/app/*/models.py`.

## Convenzioni

- PostgreSQL con estensione `pgvector`
- PK: `id` UUID
- Timestamp: `created_at`, `updated_at`, `deleted_at` su tutte le tabelle entità
- Soft delete con `deleted_at`, mai hard delete; i vincoli di unicità su righe che si cancellano sono indici parziali (`WHERE deleted_at IS NULL`), così una riga cancellata non tiene il valore per sempre
- Valori chiusi (`actor`, `origin`) come `TEXT` con un vincolo `CHECK`, non come ENUM di Postgres: aggiungere un valore è una migrazione banale
- Nomi dei vincoli deterministici (`pk_`, `fk_`, `uq_`, `ck_`, `ix_`), dalla naming convention di `backend/app/core/db.py`
- I blocchi DSP non stanno nel database: sono codice in `engine/`, con la loro definizione versionata insieme al motore
- Segreti mai in chiaro: password con hash argon2, codici e token OAuth salvati come hash
- Accessi che scadono o si revocano usano `expires_at` e `revoked_at`, non il soft delete
- I file audio dei link temporanei (`audio_file`) sono render rifatti su richiesta, non dati dell'utente: scadono con `expires_at` e le righe scadute si cancellano davvero; il loro token sta in chiaro, perché apre solo il contenuto che gli sta accanto
- Fanno eccezione i registri tecnici come `login_attempt` e `oauth_attempt`: niente `updated_at` né `deleted_at`, e le righe vecchie si cancellano davvero, perché non sono dati dell'utente ma la memoria di un limite

## Entità

### user

Chi usa piezo. La registrazione è chiusa: gli account si creano con un comando, e su un piezo installato in proprio il primo si crea dalla pagina, finché la tabella non ha nessuna riga, cancellate comprese (`backend/app/auth/first_account.py`).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| email | TEXT | in minuscolo (vincolo `CHECK`), unica fra gli utenti non cancellati |
| password_hash | TEXT | argon2 |
| display_name | TEXT | |
| preferences | JSONB | `{"features": {id: bool}}`: le funzioni opzionali della pagina che l'utente ha acceso o spento, scritte da `PUT /api/me/preferences` (`backend/app/users/preferences.py`). Vuoto finché non cambia niente: elenco delle funzioni e default stanno nella pagina (`frontend/src/features/preferences/lib/features.ts`), e una funzione che manca resta accesa. `novelty_threshold`, facoltativo, è la soglia di novità delle bozze, che legge anche il backend (`backend/app/songs/novelty.py`, 0,12 se manca) |

### web_session

Un browser che ha fatto login. Il cookie `piezo_session` (HttpOnly, SameSite=Lax, Secure quando `PUBLIC_URL` è https) porta un token casuale da 256 bit; nel database c'è solo il suo SHA-256. Sessione lato server e non JWT: uscire, cambiare password o disattivare l'utente revocano davvero (`backend/app/auth/sessions.py`).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user, indicizzata: le revoche per utente la usano |
| token_hash | TEXT | unico: SHA-256 del token del cookie |
| expires_at | TIMESTAMPTZ | 30 giorni dall'ultimo uso: la scadenza scorre |
| revoked_at | TIMESTAMPTZ | nullable: logout, cambio password, utente disattivato |
| last_seen_at | TIMESTAMPTZ | aggiornato al più ogni 5 minuti, insieme a `expires_at`, per non scrivere a ogni richiesta |

Una sessione vale se non è revocata, non è scaduta e il suo utente non è cancellato.

### login_attempt

Il registro dei tentativi di login, la memoria del limite ai tentativi sbagliati (`backend/app/auth/throttle.py`): sta nel database perché il processo può ripartire o girare in più copie. Oltre 5 errori per email o 20 per IP in 15 minuti il login risponde 429 con `Retry-After`, prima di controllare la password e senza scrivere la riga. Un login riuscito azzera il conto dell'email, non quello dell'IP. Ogni nuovo tentativo cancella le righe più vecchie di un giorno.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| email | TEXT | come scritta, normalizzata; anche se l'utente non esiste. Indice con `created_at` |
| ip | TEXT | l'indirizzo del client. Indice con `created_at` |
| succeeded | BOOLEAN | |
| created_at | TIMESTAMPTZ | indicizzata, per la pulizia |

### live_patch

La patch dal vivo di un utente, quella che pagina e client MCP modificano insieme. Il backend ne è il padrone.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user, unica fra le patch non cancellate: una patch dal vivo per utente |
| patch | JSONB | la patch completa, suono e layout |
| version | INT | parte da 0 e cresce di uno a ogni modifica; serve a riallineare i client |
| document_id | UUID | FK patch, nullable: la patch salvata che si sta modificando, il documento; vuota per una patch senza nome |
| saved_version | INT | nullable: la versione quando la patch è stata salvata o aperta l'ultima volta. Ci sono modifiche non salvate se è diversa da `version`, o vuota (il contenuto non è salvato da nessuna parte, per esempio dopo aver eliminato il documento) |
| title | TEXT | nullable, al più 120 caratteri (vincolo `CHECK`): il nome di una patch senza nome, il titolo della demo da cui è stata aperta; vuoto quando c'è un documento, che ha il suo nome |

Una patch dal vivo nuova (`init` della pagina, prima scrittura MCP) nasce senza nome con `saved_version` 0. La migrazione del documento lascia senza nome le patch dal vivo esistenti: pulite se ancora alla versione 0, con modifiche non salvate altrimenti. Il modello del documento è in [features/live-session.md](features/live-session.md) #Documento.

Una modifica blocca la riga (`SELECT ... FOR UPDATE`), applica le operazioni sulla versione corrente e scrive patch, versione, `patch_change` e pile di annulla nella stessa transazione (`backend/app/patch/service.py`).

### patch_change

La cronologia della patch dal vivo: ogni gruppo di operazioni con il suo inverso e il suo autore. Annulla e ripeti sono a loro volta modifiche, che indicano quale modifica annullano o ripetono. Le righe sono immutabili, tranne `stack`.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| live_patch_id | UUID | FK live_patch, insieme a `user_id` |
| user_id | UUID | il proprietario della patch: la FK composta (`live_patch_id`, `user_id`) verso `live_patch` impedisce che diverga |
| version | INT | la versione della patch dopo questa modifica, da 1; unica per `live_patch_id`, anche fra le righe cancellate: un numero di versione non si riusa |
| actor | TEXT | `user` o `llm` |
| oauth_client_id | UUID | FK oauth_client, nullable: il client MCP che l'ha fatta |
| ops | JSONB | le operazioni applicate |
| inverse | JSONB | le operazioni che la annullano |
| undoes | UUID | FK patch_change, nullable: la modifica che questa annulla |
| redoes | UUID | FK patch_change, nullable: la modifica che questa ripete; mai insieme a `undoes` |
| client | TEXT | nullable: la connessione da cui è arrivata, una scheda della pagina (`page:…`, un id per socket) o un client MCP (`oauth:<client_id>`) |
| request_id | TEXT | nullable: l'`id` che la pagina ha scelto per la sua `apply`, o la chiave di idempotenza di un client MCP come `mcp:<oauth_client.id>:<chiave>` (anche per annulla e ripeti); unico per `live_patch_id` (indice parziale), così una modifica rimandata dopo una riconnessione o una risposta persa non si applica due volte |
| coalesce_key | TEXT | nullable: la chiave di raggruppamento delle modifiche continue |
| stack | TEXT | nullable, `undo` o `redo` (vincolo `CHECK`): la pila su cui sta la modifica, se ci sta. L'unico campo che cambia dopo l'inserimento |
| note | TEXT | nullable, al più 160 caratteri (vincolo `CHECK`): il perché che il client MCP ha dato per la modifica, mostrato dalla pagina e restituito da `get_history` |
| document_switch | JSONB | nullable: solo sulle modifiche che aprono un documento o iniziano una patch nuova, e sui loro annulla e ripeti. `{"before": {"id", "clean", "title"}, "after": {"id", "title"}}`: il documento prima (con le sue modifiche non salvate o no) e dopo, con il titolo della patch senza nome, così annulla e ripeti rimettono anche il documento (`backend/app/patch/document.py`) |
| created_at | TIMESTAMPTZ | scritto dal backend all'applicazione: misura gli 800 ms del raggruppamento |

Le pile di annulla e ripeti vivono qui, non in memoria: un riavvio del backend non le perde, e non serve rigiocare la cronologia per ricostruirle (`backend/app/patch/history.py`). La cima di una pila è la sua riga con la versione più alta, letta con l'indice parziale `ix_patch_change_stack` (`live_patch_id`, `stack`, `version`).

- Una modifica nuova entra nella pila `undo` e svuota la pila `redo`. Se si unisce alla precedente (stessa chiave, attore e client, meno di 800 ms, niente nel mezzo) resta fuori dalle pile: il passo è la riga della prima modifica, e annullarlo applica il suo inverso.
- Annulla applica l'inverso della cima di `undo`, che esce dalla pila; la riga dell'annulla entra in `redo`.
- Ripeti applica l'inverso della cima di `redo` (una riga di annulla), che esce dalla pila; la riga del ripeti entra in `undo`, con `redoes` uguale alla modifica che quell'annulla aveva tolto.
- La pila `undo` tiene le 500 righe più recenti: le altre restano nella cronologia con `stack` vuoto.

### oauth_client

Un client MCP che ha chiesto accesso: identificato dall'URL del suo Client ID Metadata Document, o registrato dinamicamente. Solo client pubblici, senza segreto (`backend/app/oauth/clients.py`).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| client_id | TEXT | unico fra i client non ritirati (indice parziale): l'URL del metadata document o l'id assegnato (`piezo-…`) |
| registration | TEXT | `metadata_document` o `dynamic` (vincolo `CHECK`) |
| metadata | JSONB | nome, redirect URI, logo, `scope` dichiarato, già validati; per i metadata document, l'ultima copia letta |
| metadata_expires_at | TIMESTAMPTZ | nullable, solo metadata document: quando la copia va riletta, al più 60 minuti dopo la lettura |
| deleted_at | TIMESTAMPTZ | il client ritirato: oggi una registrazione dinamica che dopo un giorno non ha ancora un consenso |

Due `/authorize` che leggono insieme lo stesso documento nuovo scrivono la stessa riga (`INSERT … ON CONFLICT` sull'indice parziale).

### oauth_request

Una richiesta di autorizzazione in attesa della decisione dell'utente sulla pagina di consenso: `/authorize` non tiene niente in memoria, così un riavvio non la perde.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| request_hash | TEXT | unico: SHA-256 dell'id casuale (256 bit) che viaggia nell'URL della pagina |
| oauth_client_id | UUID | FK oauth_client |
| redirect_uri | TEXT | come presentato, porta di loopback compresa: il codice torna lì |
| scopes | TEXT[] | richiesti, con le implicazioni già espanse |
| state | TEXT | nullable, del client, restituito tale e quale |
| code_challenge | TEXT | PKCE S256 |
| resource | TEXT | nella forma canonica del server |
| expires_at | TIMESTAMPTZ | 10 minuti |
| decided_at | TIMESTAMPTZ | nullable: approvata o rifiutata, non si decide due volte |

Le richieste scadute da più di un giorno si cancellano a ogni nuova richiesta.

### oauth_grant

Il consenso di un utente a un client, con i permessi concessi: l'unità di revoca. Revocarlo, dalla pagina, da `/revoke` o per un codice o un refresh token riusati, invalida tutti i token che ha prodotto. Ogni approvazione crea un consenso nuovo, così lo stesso client su due computer ha due consensi che si revocano uno per uno.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user, indicizzata |
| oauth_client_id | UUID | FK oauth_client, indicizzata |
| scopes | TEXT[] | `patch:read`, `patch:write`, espansi: il tetto dei token |
| revoked_at | TIMESTAMPTZ | nullable: anche disattivare l'utente lo revoca, nella stessa transazione |

### oauth_token

Codici di autorizzazione, access token e refresh token, casuali a 256 bit e salvati come hash (`backend/app/oauth/tokens.py`).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| grant_id | UUID | FK oauth_grant, indicizzata |
| kind | TEXT | `code`, `access` o `refresh` (vincolo `CHECK`) |
| token_hash | TEXT | unico: SHA-256 |
| scopes | TEXT[] | quelli del token: un refresh può restringerli |
| resource | TEXT | la risorsa per cui vale (RFC 8707): l'URL canonico del server MCP |
| code_challenge | TEXT | nullable, solo per `code`: PKCE S256 |
| redirect_uri | TEXT | nullable, solo per `code`: la richiesta di token deve ripeterlo uguale |
| expires_at | TIMESTAMPTZ | codice 5 minuti, access 60 minuti, refresh 30 giorni |
| used_at | TIMESTAMPTZ | nullable: un codice vale una volta, un refresh token ruota una volta; un secondo uso revoca il consenso |
| revoked_at | TIMESTAMPTZ | nullable: gli access token precedenti finiscono con la rotazione |

Ogni verifica unisce token, consenso, client e utente: un token vale se non è scaduto (con l'ora dell'applicazione, mai `now()` del database), non è revocato, il consenso non è revocato, il client non è ritirato e l'utente non è disattivato.

### oauth_attempt

Il registro delle chiamate agli endpoint OAuth pubblici che costano lavoro (`authorize`, che può scaricare un metadata document, e `register`), la memoria del loro limite per IP (`backend/app/oauth/throttle.py`). Una chiamata rifiutata non si scrive; le righe più vecchie di un giorno si cancellano a ogni chiamata.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| kind | TEXT | `authorize` o `register` (vincolo `CHECK`) |
| ip | TEXT | l'indirizzo del client. Indice con `kind` e `created_at` |
| created_at | TIMESTAMPTZ | indicizzata, per la pulizia |

### patch

Una patch salvata nella libreria dell'utente ("Le mie patch"): un documento, che la patch dal vivo apre e che "Salva" sovrascrive. La pagina la legge e la scrive con l'API `/api/patches` e `/api/live` (`backend/app/library/`), un client MCP con `list_patches`, `open_patch` e `save_patch`.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user, indicizzata fra le patch non cancellate |
| name | TEXT | |
| graph | JSONB | la patch JSON, contratto condiviso con motore, UI e LLM |
| schema_version | INT | versione del formato di `graph`, oggi 4 |
| parent_id | UUID | FK patch, nullable: la patch da cui deriva (albero genealogico): il documento aperto per "Salva come", l'originale per "Duplica" |
| origin | TEXT | `user` o `llm`: chi l'ha salvata (`save_patch` di un client MCP è `llm`) |
| folder_id | UUID | FK patch_folder, nullable, indicizzata: la cartella che la contiene, vuota fuori da ogni cartella. Spostarla non è un salvataggio: `updated_at` e l'ordine della lista non cambiano |

Il grafo si controlla come la patch di un `replace_patch` (schema e catalogo) prima di salvarlo. "Salva" lo sostituisce con la patch dal vivo e aggiorna `updated_at`; rinominare aggiorna `updated_at` anche lui. Ogni lettura filtra su `user_id` e `deleted_at`, così la patch di un altro utente o una cancellata rispondono come una che non esiste (404). Al massimo 500 patch per utente, nomi fino a 120 caratteri. `created_at` e `updated_at` li scrive il backend con l'orologio e non con `now()`, che dentro una transazione è fermo: la lista è in ordine di ultimo salvataggio. Eliminare il documento aperto lascia la patch dal vivo senza nome (`document_id` e `saved_version` vuoti).

### patch_folder

Una cartella della libreria: un livello solo, per raggruppare le patch salvate (`backend/app/library/folders.py`). La pagina la usa con `/api/folders` e `POST /api/patches/move`, un client MCP con `save_patch` (`folder`) e `move_patches`, che la creano se manca.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| name | TEXT | al più 60 caratteri, unico fra le cartelle non cancellate dell'utente senza distinguere maiuscole (indice unico parziale su `user_id`, `lower(name)`) |

Al più 100 cartelle per utente. Eliminarla (soft) toglie le sue patch dalla cartella e le lascia in libreria; il nome torna libero. Una cartella di un altro utente o cancellata risponde come una che non esiste (404).

### Versione della patch

`live_patch.patch`, `patch.graph`, `moment.patch`, le patch delle tracce in `song.document` e `song_render.document` e le operazioni `replace_patch` dentro `patch_change.ops` e `inverse` sono patch JSON con il loro `schema_version`, oggi 4. Ogni lettura passa da `Patch` (`backend/app/patch/schema.py`), che porta alla versione corrente i dati di una versione prima (`migrate_patch`): così regge anche una riga sfuggita alla migrazione dei dati. Le migrazioni Alembic riscrivono comunque tutto, senza cambiare tabelle.

La `4169556093b0` porta alla v2:

- patch dal vivo e patch salvate perdono `layout.cables` e passano a `schema_version` 2, colonna compresa;
- nella cronologia `connect` perde `color`, `set_cable_color` sparisce e le patch dentro `replace_patch` passano alla v2. Le righe restano tutte, con versione, autore e legami di annulla e ripeti: una modifica che cambiava solo un colore resta senza operazioni ed esce dalle pile, perché annullarla non cambierebbe niente. Senza la riscrittura il backend non saprebbe leggere la cronologia vecchia (modelli delle operazioni stretti), e annulla, ripeti e `get_history` fallirebbero;
- il downgrade torna alla v1 con colori assegnati per posizione (indice del cavo modulo 6): i colori scelti prima e le modifiche di solo colore non tornano.

La `790ec75b06e3` porta alla v3:

- patch dal vivo, salvate e dei momenti passano a `schema_version` 3, colonne comprese, e ogni Tastiera prende `voices` 1, la voce con cui suonava; le patch dentro `replace_patch` lo stesso. Le altre operazioni non cambiano: `add_module` riempie i parametri che mancano, e la v2 non aveva cavi verso i parametri;
- il downgrade toglie `voices` e i cavi verso i parametri, che la v2 non sa tenere; nella cronologia spariscono `set_amount` e i `connect` con profondità, e la modifica che li conteneva esce dalle pile, perché annullarla in v2 non ridarebbe quello che l'utente aveva fatto.

La `0eeaf3c3c69c` porta alla v4 ([features/subpatch.md](features/subpatch.md)):

- ogni patch salvata passa a `schema_version` 4, colonne comprese, e così le patch delle tracce dei brani e quelle dentro `replace_patch`; nient'altro cambia, perché definizioni, istanze di sub-patch e nomi dei moduli nascono con la v4;
- il downgrade toglie quello che la v3 non sa tenere: le definizioni, le istanze con i loro cavi e i nomi dei moduli; nella cronologia spariscono le operazioni della v4 (`set_definition`, `remove_definition`, `set_label`, le operazioni dentro una definizione, `add_module` di un'istanza), e la modifica che le conteneva esce dalle pile.

Il codice di prima non legge i dati della versione nuova: migrazione e codice nuovo vanno insieme, come fa il deploy `recreate` (migrazione, poi avvio).

### moment

L'unità che si ascolta, si renderizza e si etichetta: una patch suonata con una sequenza di note (`backend/app/moments/`, funzionamento in [features/moments.md](features/moments.md)). Immutabile, tranne il titolo. Nasce solo da un gesto dell'utente nella pagina (`POST /api/moments`); un client MCP la legge, non la crea.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK; unica con `user_id`, bersaglio della FK composta di `annotation` |
| user_id | UUID | FK user. Indice con `created_at` fra i momenti non cancellati |
| title | TEXT | nullable, al più 120 caratteri (vincolo `CHECK`) |
| patch | JSONB | la patch intera com'era quando è stata suonata, suono e layout: un'istantanea, non un riferimento, perché la patch dal vivo va avanti e può non essere mai salvata, e una patch salvata si sovrascrive |
| schema_version | INT | versione del formato di `patch`, oggi 4 |
| patch_id | UUID | FK patch, nullable: il documento che la patch dal vivo stava modificando, da dove viene il momento |
| notes | JSONB | `[{time_s, note, velocity, duration_s}]` in ordine di tempo: inizio in secondi dall'inizio del momento, nota MIDI (60 è il do centrale), velocity da 0 a 1, durata in secondi. Al più 1000 note |
| duration_s | DOUBLE PRECISION | da 0 escluso a 60 (vincolo `CHECK`): quanto dura il render. Una nota tenuta oltre la fine si taglia |
| tempo_bpm | DOUBLE PRECISION | nullable, da 20 a 400 (vincolo `CHECK`): il tempo dichiarato, se c'è |

`created_at` e `updated_at` li scrive il backend con l'orologio, come per `patch`: la lista è in ordine di creazione, a pagine (`created_at`, `id`). Al più 2000 momenti per utente. Cancellare un momento (soft) rende irraggiungibili anche render e giudizi.

### render

Un momento renderizzato da un `engine.wasm`, con le feature misurate sull'audio. Una riga per momento e versione del motore (indice unico parziale su `moment_id`, `engine_version`): lo stesso motore dà gli stessi campioni, quindi non si renderizza due volte; quella di un motore più vecchio resta, perché è l'audio che l'utente ha sentito quando ha dato il suo giudizio.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| moment_id | UUID | FK moment |
| engine_version | TEXT | SHA-256 di `engine.wasm` |
| sample_rate | INT | 48000, come l'AudioContext della pagina |
| frames | INT | campioni per canale |
| samples_sha256 | TEXT | SHA-256 dei campioni float32, canale sinistro poi destro, come lo calcolano i test d'identità |
| features | JSONB | le feature audio con la loro versione (`version`), descritte in [features/moments.md](features/moments.md) #Feature |
| features_version | INT | `FEATURES_VERSION` di `backend/app/render/features.py` al momento della misura: le feature di una versione vecchia si ricalcolano dall'audio salvato |
| audio_embedding | VECTOR(512) | nullable: l'embedding CLAP dell'audio salvato (il FLAC), di lunghezza 1 ([features/moments.md](features/moments.md) #Embedding). Nullo se il render è stato fatto senza il modello, finché `python -m app.render.cli embed-missing` non lo calcola |
| embedding_model | TEXT | nullable: il modello e l'esportazione che l'hanno calcolato (`app.clap.EMBEDDING_MODEL`, per esempio `laion/clap-htsat-unfused@8fa0f1c6d043/1`). Si confrontano solo vettori dello stesso modello. Un vincolo `CHECK` li vuole nulli o pieni insieme |

L'estensione `vector` la crea la migrazione dell'embedding. Nessun indice approssimato (HNSW o IVFFlat): la ricerca legge i render di un solo utente, al più qualche migliaio con i suoi 2000 momenti, e una scansione esatta col coseno su 4000 vettori da 512 costa 12 ms (35 ms su 20000), senza perdere risultati. Un indice HNSW, con il filtro per utente applicato dopo, chiederebbe la scansione iterativa per non restituire meno risultati del dovuto: conviene quando le righe diventano centinaia di migliaia.

### render_audio

L'audio di un render, compresso: FLAC stereo a 16 bit. Sta in una tabella a parte così leggere render e feature non legge mai l'audio; sta in Postgres, così il backup notturno del database lo copre senza volumi nuovi (`deploy/backup.env`). Parte del render come una colonna: niente `deleted_at`, segue il suo render.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| render_id | UUID | FK render, unica |
| media_type | TEXT | `audio/flac` |
| content | BYTEA | i byte del file |
| byte_size | INT | la dimensione, per le liste senza leggere `content` |

Un minuto di audio sono al più qualche MB; un momento di pochi secondi, qualche centinaio di KB.

### audio_file

Un file audio dietro un link temporaneo, per i client MCP: il render di `render_audio` o il mix e le tracce di un render di brano (`song_render`). Il link è `PUBLIC_URL/api/audio/<token>` e si scarica senza sessione, con una GET qualsiasi. Scade dopo 24 ore; ogni nuovo file cancella prima quelli scaduti, e i file non scaduti di un utente pesano al più 1 GiB insieme.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| song_render_id | UUID | nullable, FK song_render con `ON DELETE CASCADE`, indice: il render di brano a cui appartiene; nullo per `render_audio` |
| track_id | TEXT | nullable: la traccia del render di brano, nullo per il mix |
| token | TEXT | unico: la parte segreta del link (`token_urlsafe(32)`) |
| link_expires_at | TIMESTAMPTZ | scadenza del link pubblico, anche quando il proprietario conserva il mix |
| filename | TEXT | il nome del file scaricato |
| media_type | TEXT | `audio/flac` per il mix e i render singoli, `audio/wav` per le tracce float32 |
| wav | BYTEA | nullable, solo sui nuovi mix di brani. WAV a 24 bit ricavato dai campioni float, letto solo al download |
| content | BYTEA | i byte del file |
| byte_size | INT | dimensione di `content`. Per la quota si somma anche la lunghezza di `wav` |
| sample_rate | INT | 48000 |
| frames | INT | campioni per canale |
| samples_sha256 | TEXT | SHA-256 dei campioni float32, come in `render` |
| engine_version | TEXT | SHA-256 di `engine.wasm` |
| expires_at | TIMESTAMPTZ | nullable, indice con `user_id` per la quota, e da solo per la pulizia: nullo per il mix di un render di brano conservato, che resta con il suo render e non conta nella quota |

### song

Un brano dell'utente: il documento con le tracce, ognuna con la sua patch dentro ([features/songs.md](features/songs.md)). Si crea e si cambia dai tool MCP e dalla pagina; ogni cambio sostituisce il documento intero.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user; indice parziale con `updated_at` sui brani non cancellati |
| title | TEXT | al più 120 caratteri (vincolo `CHECK`) |
| document | JSONB | il documento di `backend/app/songs/schema.py`; le patch delle tracce si migrano alla lettura come ogni patch |
| schema_version | INT | versione dello schema del brano, oggi 1 |
| version | INT | 1 alla creazione, uno in più a ogni cambio: il confronto di `expected_version` |
| audio_embedding | VECTOR(512) | nullable: l'embedding CLAP del mix del suo render più recente, il suono del brano anche dopo che il render è scaduto ([features/drafts.md](features/drafts.md) #Brani giudicabili (G3)) |
| embedding_model | TEXT | nullable: il modello che l'ha calcolato |
| embedding_version | INT | nullable: la versione del brano da cui viene. Un vincolo `CHECK` vuole i tre nulli o pieni insieme |
| round_id | UUID | nullable, FK song_round, indice: il giro di cui il brano è una bozza |
| commitments | TEXT[] | su cosa si impegna la bozza, una frase per voce, al più 8; vuoto per un brano fuori dai giri |
| draft_status | TEXT | nullable: `proposed`, `discarded` o `chosen` (vincolo `CHECK`); pieno se e solo se c'è `round_id` (vincolo `CHECK`) |
| discard_reason | TEXT | nullable, al più 300 caratteri (vincolo `CHECK`): perché la bozza è stata scartata |
| novelty | DOUBLE PRECISION | nullable: 1 meno la somiglianza più alta fra il suo mix e i brani già fatti ([features/drafts.md](features/drafts.md) #Novità (G5)); vuota per un brano fuori dai giri o senza niente da confrontare |
| nearest_song_id | UUID | nullable, FK song: il brano già fatto più vicino |
| novelty_version | INT | nullable: la versione della bozza misurata |

### song_round

Un giro di bozze: i brani proposti insieme per un intento, e quello che l'utente ha scelto ([features/drafts.md](features/drafts.md) #Bozze (G4)). Lo apre un client MCP (`start_round`); la scelta la fa la pagina.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user; indice parziale con `created_at` sui giri non cancellati |
| title | TEXT | al più 120 caratteri (vincolo `CHECK`) |
| intent | TEXT | a cosa serve la musica, con le parole dell'utente; al più 2000 caratteri (vincolo `CHECK`) |
| avoid | TEXT[] | cosa nessuna bozza deve fare, una frase per voce, al più 12 |
| cues | JSONB | nullable: il foglio dei cue di un video (fps, fotogrammi, cue), dal ponte con Motio |
| chosen_song_id | UUID | nullable, FK song: la bozza scelta |

Al più 200 giri per utente. Eliminare un giro (soft) elimina anche le sue bozze, tranne quella scelta.

### song_render

Un render di una versione di un brano: mix e, a richiesta, tracce separate, i cui file stanno in `audio_file`. È lavoro fatto su richiesta: niente `deleted_at`, scade con `expires_at` (24 ore) e le righe scadute si cancellano davvero, con i loro file, quando si chiede un render nuovo. Un render giudicato dall'utente si conserva: `expires_at` nullo, per lui e per il file del suo mix (al più 400 per utente).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| song_id | UUID | FK song; indice con `song_version` per ritrovare il render di una versione |
| song_version | INT | la versione del brano renderizzata |
| document | JSONB | copia del documento a quella versione: il brano può cambiare mentre si renderizza |
| engine_version | TEXT | SHA-256 di `engine.wasm` |
| stems | BOOLEAN | se tiene anche un file per traccia |
| stems_token | TEXT | nullable, unico, token dello ZIP valido finché sono disponibili tutte le tracce |
| loop | BOOLEAN | coda ripiegata sull’inizio, falso per i render precedenti |
| status | TEXT | `queued`, `rendering`, `done` o `failed` (vincolo `CHECK`), indice: all'avvio quelli in attesa o in corso diventano `failed` |
| progress | DOUBLE | da 0 a 1 (vincolo `CHECK`) |
| error | TEXT | nullable: perché è fallito, in italiano |
| report | JSONB | nullable, a render fatto: durata; del mix hash, feature, curva per battuta, volume percepito (`loudness_lufs`), bande e avvisi di equilibrio (`balance`); per ogni traccia id, nome, guadagno, pan, hash, feature, livello per battuta, volume percepito e bande nel mix; le tracce mute ([features/songs.md](features/songs.md) #Il render) |
| finished_at | TIMESTAMPTZ | nullable |
| expires_at | TIMESTAMPTZ | nullable, indice, per la pulizia: nullo per un render conservato |
| audio_embedding | VECTOR(512) | nullable: l'embedding CLAP del mix, a render fatto; nullo senza il modello, finché `embed-missing` non lo calcola |
| embedding_model | TEXT | nullable, pieno o nullo con `audio_embedding` (vincolo `CHECK`) |

### annotation

Il giudizio dell'utente su un momento o sul render di un brano, dopo averlo ascoltato: il gesto su cui lavora M7. Nasce solo dalla pagina (`POST /api/moments/{id}/annotations`, `POST /api/songs/{id}/renders/{render_id}/annotations`).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| moment_id | UUID | nullable, FK composta (`moment_id`, `user_id`) verso `moment`: il giudizio è del proprietario del momento. Indice fra i giudizi non cancellati |
| user_id | UUID | il proprietario del momento o del brano |
| render_id | UUID | FK render, nullable: il render del momento ascoltato; senza, la pagina intende l'ultimo |
| song_render_id | UUID | nullable, FK song_render, indice fra i giudizi non cancellati: il render di brano ascoltato, che da lì si conserva. Un vincolo `CHECK` vuole pieno esattamente uno fra `moment_id` e `song_render_id` |
| valence | DOUBLE PRECISION | nullable, da -1 (spiacevole, triste) a 1 (piacevole) (vincolo `CHECK`) |
| arousal | DOUBLE PRECISION | nullable, da -1 (calmo) a 1 (agitato) (vincolo `CHECK`) |
| words | TEXT[] | parole libere, in minuscolo e senza ripetizioni; al più 12, di 40 caratteri |
| note | TEXT | nullable, al più 500 caratteri (vincolo `CHECK`) |

Un vincolo `CHECK` vieta il giudizio vuoto: almeno uno fra valenza, attivazione, parole e nota.

### session

Una sessione di lavoro con l'LLM.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| title | TEXT | nullable |

### event

Quello che succede in una sessione con l'LLM fuori dalla patch dal vivo, che ha la sua cronologia in `patch_change`: render, etichette, proposte.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| session_id | UUID | FK session |
| actor | TEXT | `user` o `llm` |
| action | TEXT | es. `render`, `annotate` |
| target_type | TEXT | `patch`, `moment`, ... |
| target_id | UUID | |
| payload | JSONB | dettaglio dell'azione |

## Relazioni

- `user` 1-N `web_session`
- `user` 1-N `audio_file`
- `user` 1-N `song`, `song` 1-N `song_render`, `song_render` 1-N `audio_file` (il mix e le tracce)
- `user` 1-1 `live_patch`, `live_patch` 1-N `patch_change`, `patch` 1-N `live_patch` (via `document_id`: il documento aperto)
- `user` 1-N `oauth_grant`, `oauth_client` 1-N `oauth_grant`, `oauth_grant` 1-N `oauth_token`
- `oauth_client` 1-N `oauth_request`, `oauth_client` 1-N `patch_change`
- `user` 1-N `patch`, `user` 1-N `session`
- `patch` 1-N `patch` (via `parent_id`): albero delle mutazioni
- `user` 1-N `patch_folder`, `patch_folder` 1-N `patch` (via `folder_id`, facoltativo)
- `user` 1-N `moment`, `patch` 1-N `moment` (via `patch_id`, facoltativo: il documento d'origine)
- `moment` 1-N `render` (uno per versione del motore), `render` 1-1 `render_audio`
- `moment` 1-N `annotation`, `render` 1-N `annotation` (il render ascoltato)
- `session` 1-N `event`

## Migrazioni

In `backend/alembic/versions/`, con Alembic in modalità async: `make db-migrate` le applica, `make db-revision msg="..."` ne genera una nuova dai modelli. Un test le porta su, giù e di nuovo su, e verifica che dai modelli non resti nulla da generare.
