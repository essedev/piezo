# Sessione dal vivo

Stato: realizzata in M3 (vedi [ROADMAP](../ROADMAP.md)): server in `backend/app/live/` e `backend/app/patch/`, pagina in `frontend/src/features/patch/` (`lib/live-session.ts` e `hooks/use-patch-session.ts`). Il perché del backend padrone della patch è in [ARCHITECTURE.md](../ARCHITECTURE.md) #Decisioni chiave; qui stanno protocollo e regole.

## Modello

- Ogni utente ha una patch dal vivo (`live_patch`) con un numero di versione che cresce di uno a ogni modifica. Il backend è l'unico che la cambia: applica le operazioni, scrive patch, versione e riga di cronologia (`patch_change`) nella stessa transazione, poi avvisa tutti i client collegati.
- I client sono pari: una o più schede del browser e i client MCP ([mcp](mcp.md)). Nessuno ha una corsia preferenziale.
- La pagina suona la sua copia locale: chi gira una manopola sente il cambio subito, senza aspettare il server.

## Documento

La patch dal vivo modifica un documento: una patch salvata in "Le mie patch" oppure una patch senza nome. Il perché del modello (documento modificabile, non istantanee immutabili) è in [ARCHITECTURE.md](../ARCHITECTURE.md) #Decisioni chiave; i campi sono in [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) (`live_patch.document_id`, `saved_version`, `patch_change.document_switch`), la logica in `backend/app/patch/document.py` e `backend/app/library/documents.py`.

- **Documento e modifiche non salvate.** `document_id` è la patch salvata aperta (vuoto: senza nome), `saved_version` la versione della patch dal vivo quando è stata salvata o aperta l'ultima volta. Ci sono modifiche non salvate quando la versione è diversa, o quando il contenuto non sta da nessuna parte (`saved_version` vuoto, per esempio dopo aver eliminato il documento aperto). Una patch nuova, vuota o da una demo, è senza nome e senza modifiche. Una patch senza nome aperta da una demo tiene il titolo della demo (`live_patch.title`): è il nome che mostra, e "Salva come" lo propone; salvarla le dà un documento, il cui nome prende il posto del titolo. Il titolo sta nei due lati di `document_switch`, così annulla e ripeti lo riportano.
- **Aprire e iniziare.** Aprire una patch salvata o una demo, o iniziare una patch nuova, sostituisce la patch dal vivo con una sola modifica `replace_patch`: si annulla, resta in cronologia e arriva alle pagine come una `change`. Nella stessa transazione cambia il documento. Sopra modifiche non salvate si rifiuta (409, o il risultato del tool), finché chi chiede non dice di scartarle (`discard_unsaved`): la pagina lo chiede all'utente. Non c'è più la copia automatica prima di caricare un modello.
- **Annullare un'apertura** torna al documento di prima, con le sue modifiche non salvate se c'erano; ripeterla torna al documento aperto. Dopo ogni annulla o ripeti su un documento, se il contenuto è di nuovo uguale al grafo salvato le modifiche non salvate spariscono. Per una patch senza nome questo confronto non c'è: annullare fino al punto di partenza la lascia "modificata", un falso allarme innocuo.
- **Salvare** sovrascrive il grafo del documento aperto (`updated_at` cambia); su una patch senza nome si rifiuta: serve **Salva come**, che crea una patch nuova figlia del documento aperto (`parent_id`, la genealogia) e la apre. Salvare non è una modifica della patch: non tocca versione né cronologia, e le pagine ricevono un messaggio `document`. Lo stesso messaggio arriva quando il documento aperto viene rinominato o eliminato.

## Presenza

Ogni pagina dice al server se il suo audio è acceso e quali note sono premute, con un messaggio `presence` a ogni cambio. Il server lo tiene in memoria, sulla connessione, senza rispondere e senza scrivere nel database; lo legge il tool MCP `get_session`. Una pagina che si chiude esce dal conto.

## Pagina: stato confermato e modifiche in attesa

La pagina tiene due cose:
- la **patch confermata**, cioè l'ultima versione ricevuta dal server;
- le **modifiche in attesa**, cioè i gruppi di operazioni inviati e non ancora confermati, in ordine.

La patch che si vede e si sente è quella confermata con sopra le modifiche in attesa, riapplicate in ordine. Ogni volta che arriva una modifica, propria o di un altro client, la pagina aggiorna la confermata, toglie dalla coda il gruppo confermato se è il suo, e riapplica gli altri. Un gruppo che non si applica più sulla nuova base viene scartato in silenzio, perché il server lo rifiuterà comunque.

## Concorrenza: si applica sulla versione corrente

Il server applica ogni gruppo sulla patch com'è in quel momento, non sulla versione che il client aveva visto. Le operazioni hanno senso anche su una base più nuova: due manopole diverse, un modulo spostato mentre un altro client collega un cavo. Un gruppo viene rifiutato solo se non è valido sulla patch corrente, per esempio un cavo verso un modulo appena tolto. Il client manda comunque la versione che aveva visto: serve ai log e al confronto stretto che un client MCP chiede con `expected_version`.

Scartato il rifiuto per versione diversa: con l'LLM e chi suona al lavoro insieme, ogni modifica arrivata nel mezzo farebbe tornare indietro una manopola sotto le dita.

## Annulla e ripeti

- La pila è una sola per patch, condivisa da tutti i client e da tutti gli autori: annulla toglie l'ultima modifica, chiunque l'abbia fatta. La patch è un oggetto solo, e chi suona deve poter togliere con Cmd+Z quello che l'LLM ha appena aggiunto.
- Scartato l'annulla per autore: annullare una modifica vecchia sopra modifiche più nuove può fallire o dare un risultato che nessuno ha mai visto. Con la pila unica l'inverso dell'ultima modifica si applica sempre, perché ogni cambio passa dalla pila, sostituzioni di patch comprese.
- Annulla e ripeti sono a loro volta modifiche: alzano la versione, finiscono in `patch_change` con `undoes` o `redoes` e si trasmettono come le altre. Una modifica nuova svuota la pila di ripeti.
- La pila ha al massimo 500 voci: le più vecchie escono dalla pila ma restano nella cronologia.
- La pila si ricostruisce dal database: un riavvio del backend non la perde. Sta nelle righe di `patch_change` (campo `stack`, vedi [DATABASE_SCHEMA](../DATABASE_SCHEMA.md)), non in memoria.
- Annulla e ripeti non sono ottimistici: la pagina li chiede al server e mostra il risultato quando arriva. Viaggiano sullo stesso canale delle modifiche, quindi arrivano dopo quelle già inviate.

## Raggruppamento

Le modifiche continue, come una manopola trascinata o un modulo spostato, portano una chiave di raggruppamento. Il server unisce una modifica a quella precedente se hanno la stessa chiave, lo stesso autore e lo stesso client, se sono passati meno di 800 ms e se nel mezzo non c'è altro. Ne resta un solo passo di annulla, con l'inverso della prima e le operazioni dell'ultima: le chiavi si usano solo per operazioni che impostano un valore, dove conta l'ultimo. Mentre trascina, la pagina manda al massimo un aggiornamento ogni 50 ms per chiave, e sempre l'ultimo valore quando il gesto finisce.

## Protocollo

WebSocket su `/ws/live`, autenticato dal cookie della pagina, con controllo dell'`Origin` all'apertura. Messaggi JSON con un campo `type`.

Dal client:
- `apply`: `id` scelto dal client (la pagina usa un UUID), `base_version`, `ops`, `coalesce_key` facoltativa.
- `undo`, `redo`.
- `init`: `patch`. Si manda solo se il server ha detto che l'utente non ha ancora una patch dal vivo: diventa la sua patch alla versione 0, senza nome e senza modifiche. La pagina manda la patch che una versione precedente di piezo aveva lasciato nel browser, se c'è e il server la accetta, altrimenti la prima demo; poi la toglie dal browser.
- `arrange`: `id` scelto dal client, come per `apply`. Il comando "Disponi": il server dispone i moduli per flusso del segnale (`backend/app/patch/arrange.py`) e applica gli spostamenti come una sola modifica di `move_module`, che torna a tutti come `change` con quell'`id`. Se i moduli sono già in ordine risponde `reject` con l'errore "i moduli sono già in ordine"; un `id` già applicato ha `reject` con `error` `null`, come una `apply` rimandata.
- `presence`: `audio` (booleano, l'audio della pagina è acceso), `notes` (le note MIDI premute ora, da 0 a 127, al massimo 128). Si manda a ogni cambio di uno dei due, anche quando l'audio si spegne (`audio: false`, `notes: []`). Nessuna risposta; un messaggio non valido ha il solito `reject`.

Dal server:
- `snapshot`: `version`, `patch` (o `null` se non c'è ancora), `can_undo`, `can_redo`, `client`, `document`. Arriva all'apertura, a ogni riconnessione e, dopo un `init` riuscito, a tutte le schede dell'utente. `client` è l'id che il server ha dato a questa connessione (`page:…`): la pagina riconosce le sue modifiche da `client` e `id`. `document` è `{id, name, dirty}`: l'id e il nome della patch salvata aperta (per una patch senza nome `id` è `null` e `name` il titolo della demo da cui viene, o `null`) e se ci sono modifiche non salvate.
- `change`: `version`, `ops`, `kind` (`do`, `undo`, `redo`), `actor`, `client`, `client_name` (il nome del client MCP che l'ha fatta, `null` per la pagina), `id` della `apply` che l'ha prodotta (`null` per annulla e ripeti della pagina; per un client MCP la sua chiave di idempotenza con il prefisso del client), `note` (il perché che il client MCP ha dato, al più 160 caratteri nella lingua dell'utente, `null` se non c'è), `can_undo`, `can_redo`, `document` come nello `snapshot`, dopo la modifica. Arriva a tutte le schede dell'utente, nello stesso ordine di versione. Le modifiche fatte dall'API HTTP (aprire, iniziare) hanno `client` `null`: nessuna scheda le riconosce come sue.
- `document`: `version` (quella corrente della patch, che non cambia), `document` come nello `snapshot`. Il documento è cambiato senza una modifica della patch: salvato, salvato come, rinominato o eliminato. Arriva a tutte le schede dell'utente, nell'ordine delle modifiche.
- `test_note`: `note` (MIDI), `velocity`, `duration_ms`, `client_name`. Un client MCP chiede di suonare una nota di prova: la pagina la suona sulle tastiere della patch se l'audio è acceso. Non è una modifica e non tocca versione né cronologia.
- `reject`: `id`, `error` con il messaggio dell'operazione, `version` corrente (`null` se la patch dal vivo non c'è ancora). Solo a chi ha mandato il messaggio. `id` è `null` per annulla e ripeti con la pila vuota, per un `init` non valido e per un messaggio illeggibile. `error` è `null` in un caso solo: una `apply` con un `id` già nella cronologia, cioè rimandata dopo una riconnessione quando il server l'aveva già applicata; lo `snapshot` la contiene già, e la pagina la toglie dalla coda in silenzio.

Un secondo `init`, da una scheda arrivata seconda, non ha risposta: lo `snapshot` della prima ha già raggiunto anche lei.

Riconnessione: la pagina riceve un nuovo `snapshot`, lo prende come patch confermata e rimanda le modifiche ancora in attesa. Mentre il canale è chiuso si può continuare a suonare e modificare: le modifiche aspettano in coda, e la pagina mostra che è scollegata ("Scollegato dal server, riconnessione in corso"). Riprova con attese che raddoppiano da mezzo secondo a dieci. Se arriva una `change` con una versione che non segue quella confermata, o che non si applica, la pagina chiude il canale e riparte da uno `snapshot`.

Chiusura con 1008: la sessione di login non vale (all'apertura) o non vale più. La pagina non riprova e torna al login. Il logout chiude subito i canali della sua sessione; una revoca da un altro processo (cambio password o disattivazione dal comando degli account) o la scadenza si scoprono al controllo periodico, ogni 30 secondi (`live_session_check_seconds`).

## API HTTP del documento

Sotto `/api`, con il cookie della pagina e il controllo dell'`Origin` come il resto (le richieste non sicure vogliono un corpo JSON, anche `{}`). Errori con `detail` leggibile in italiano. Ogni scrittura prende il lock dell'utente fino alla trasmissione, così pagine e client MCP vedono modifiche e documenti in ordine (`backend/app/library/live_api.py`).

- `GET /api/live/document`: `{id, name, dirty, version}`; senza patch dal vivo `{null, null, false, 0}`.
- `POST /api/live/open`: `{patch_id}`, `{demo_id}` oppure `{moment_id}` (uno solo), `discard_unsaved` facoltativo (`false`). La patch di un momento si apre come una demo: senza nome, con il titolo del momento ("Momento del <giorno>" se non ne ha uno). Risponde come `GET /api/live/document`. 409 con `detail` e `document` se ci sono modifiche non salvate e `discard_unsaved` è falso; 404 per una patch, una demo o un momento che non c'è; 422 per un corpo con più fonti o nessuna.
- `POST /api/live/new`: `{demo_id?, discard_unsaved?}`. Una patch senza nome, vuota o dalla demo; 409 e 404 come sopra.
- `POST /api/live/save`: `{}`. Sovrascrive il documento aperto; 409 se la patch è senza nome ("usa Salva come").
- `POST /api/live/save-as`: `{name}`. Crea la patch salvata figlia del documento aperto e la apre; 422 per un nome vuoto o oltre i 120 caratteri, 409 con la libreria piena.
- `GET /api/live/footprints`: `{modules: {id: {width, height, inputs: {porta: {x, y}}, outputs: {...}}}}`, l'ingombro di ogni modulo della patch dal vivo in unità del canvas (px a zoom 1) e il centro di ogni presa, dall'angolo in alto a sinistra del modulo. La formula sta in `backend/app/patch/footprint.py`, e `frontend/e2e/footprint.spec.ts` la confronta con la pagina.
- `GET /api/demos`: `[{id, title, description, module_types}]`, nell'ordine del manifest (`patches/demos/manifest.json`).
- Libreria (`/api/patches`): oltre a lista, lettura, creazione, rinomina ed eliminazione, `POST /api/patches/{id}/duplicate` con `{name?}` crea una copia figlia dell'originale ("<nome> (copia)" senza nome). La lista è in ordine di ultimo salvataggio (`updated_at`). Rinominare o eliminare il documento aperto manda il messaggio `document` alle pagine; eliminarlo lascia la patch dal vivo senza nome e con modifiche non salvate.

## Processo

Un solo processo backend tiene i canali aperti e distribuisce le modifiche in memoria. Se un giorno i processi diventano più di uno, la distribuzione passa da Postgres (`LISTEN/NOTIFY`), senza cambiare il protocollo.

## Test

- I casi condivisi in `contracts/` coprono le operazioni; annulla, ripeti e raggruppamento hanno i loro test sul server, con Postgres vero.
- Concorrenza: due client che modificano insieme convergono sulla stessa patch, e un gruppo non più valido viene rifiutato senza toccare il resto.
- Riavvio: pila di annulla e patch tornano uguali dopo un riavvio del backend.
- E2E: due schede sulla stessa patch, una modifica nell'una si vede e si sente nell'altra; annulla dall'altra scheda.
- Documento (`backend/tests/test_documents.py`): ciclo di vita con salva e salva come, modifiche non salvate e annulla che le toglie, apertura rifiutata e forzata, annulla e ripeti di un'apertura, rinomina ed eliminazione del documento aperto, duplica, demo, ingombri, presenza e `arrange`.
