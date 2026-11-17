# MCP con OAuth

Stato: realizzato in M4 (vedi [ROADMAP](../ROADMAP.md)): server di autorizzazione in `backend/app/oauth/`, server MCP e tool in `backend/app/mcp/`, avviso e nota di prova nella pagina (`frontend/src/features/patch/lib/remote-notice.ts`, `frontend/src/features/workspace/hooks/use-remote-notices.ts`). Il perché delle scelte di fondo è in [ARCHITECTURE.md](../ARCHITECTURE.md) #Decisioni chiave; qui stanno i requisiti di dettaglio, compresi quelli che la specifica dà per scontati e che i client veri mettono alla prova.

## Dove vive

- Server MCP nel backend, trasporto Streamable HTTP su `/mcp`, specifica 2026-07-28, SDK Python ufficiale 2.x (`MCPServer`).
- Lo stesso processo è anche il server di autorizzazione, con tutto lo stato in Postgres: niente stato in memoria, così un riavvio non fa cadere accessi né codici in corso.
- Le route OAuth stanno alla radice (`/authorize`, `/token`, `/register`, `/revoke`, `/.well-known/...`): l'issuer è l'origine nuda, senza percorso.

## Autorizzazione

**Flusso.** `/authorize` non emette mai un codice: registra la richiesta (`oauth_request`, 10 minuti, una sola decisione) e manda alla pagina di consenso della UI (`/consent?request=…`), che passa dal login. Il codice nasce solo quando l'utente approva, con i permessi che ha scelto (può restringerli). Gli errori che non si possono rimandare al client (client sconosciuto, redirect non registrato) restano sulla pagina (`/consent?error=…`): mai un redirect verso un indirizzo non registrato. Si implementa su FastAPI e non con il kit di server di autorizzazione dell'SDK MCP: quel kit pubblica solo metodi di autenticazione con segreto, non conosce i metadata document, non mette `iss` nelle risposte d'errore, confronta i redirect esattamente anche su loopback e non manda `scope` nel 401.

**Registrazione dei client.**
- Preferita: Client ID Metadata Document. Il `client_id` è un URL HTTPS con un percorso, senza utente, frammento o segmenti `..`; il documento si scarica e deve dichiarare lo stesso `client_id`.
- Solo client pubblici: un documento o una registrazione con `client_secret`, o con un metodo di autenticazione diverso da `none`, si rifiuta. Gli URI di redirect devono essere HTTPS o `http` su loopback, come chiede la specifica: niente schemi personalizzati.
- Lo scaricamento è un punto di attacco, perché `/authorize` è pubblico: niente redirect, ogni IP risolto deve essere pubblico, al massimo 64 KB (contati sul corpo grezzo: un documento compresso si rifiuta), 5 secondi in tutto compresa la risoluzione DNS, copia in cache per quanto dice `Cache-Control`, 10 minuti se non dice niente, mai più di 60. Contro il DNS rebinding la connessione va all'IP già controllato, con il nome solo in SNI e nell'header `Host`: il certificato si verifica comunque sul nome (`backend/app/oauth/cimd.py`). Il limite di frequenza è per IP, in Postgres (`oauth_attempt`): 30 richieste a `/authorize` in 10 minuti, 30 registrazioni dinamiche all'ora.
- Per compatibilità: registrazione dinamica (deprecata dalla specifica), attivabile e disattivabile da configurazione (`OAUTH_DYNAMIC_REGISTRATION`). Spegnerla toglie l'endpoint e la voce dai metadati, ma i client già registrati continuano a funzionare. Una registrazione dinamica che dopo un giorno non ha ancora un consenso si ritira (soft delete), così `/register`, che è pubblico, non riempie la tabella: è il caso dei client ritirati.
- Se il documento di un client non dichiara `scope`, si usa l'insieme pubblicato dal server; altrimenti il flusso fallisce con `invalid_scope`.

**Metadati** (RFC 8414 per il server di autorizzazione, RFC 9728 per la risorsa `/mcp`). Oltre a quelli standard, dichiarare esplicitamente:
- `client_id_metadata_document_supported: true`;
- `authorization_response_iss_parameter_supported: true`, e `iss` in ogni risposta di autorizzazione (RFC 9207);
- `none` fra i metodi di autenticazione di token e revoca: i client pubblici, come Claude Code, senza `none` ignorano il metadata document e ripiegano sulla registrazione dinamica.

**Redirect su loopback.** Per gli URI `http://127.0.0.1` e `http://localhost` la porta non conta (OAuth 2.1): i client da terminale aprono una porta diversa a ogni avvio. Schema, host, percorso, query e frammento devono comunque coincidere esattamente.

**Issuer.** Si confronta come stringa esatta (RFC 9207). Attenzione alle librerie che normalizzano un URL senza percorso aggiungendo la barra finale: una barra in più si presenta al client come un attacco di mix-up. Viene da `PUBLIC_URL` (in sviluppo `http://localhost:4690`, l'origine di Vite), ridotto a una sola grafia all'avvio (minuscolo, senza barra finale; un percorso fa fallire l'avvio), e i metadati si costruiscono come stringhe, mai come URL.

**Token.**
- Casuali a 256 bit, salvati solo come hash.
- Durate: codice 5 minuti, access token 60 minuti, refresh token 30 giorni.
- Access e refresh appartengono allo stesso consenso (`oauth_grant`), che è l'unità di revoca: revocare uno dei due, o il consenso dalla UI, li invalida tutti.
- Il codice vale una volta sola; un codice riusato revoca tutto ciò che quel codice aveva prodotto.
- Il refresh ruota entrambi i token, può solo restringere i permessi e conserva la risorsa. Il refresh token usato una seconda volta revoca il consenso, come il codice riusato; gli access token precedenti del consenso finiscono con la rotazione. I permessi stanno su ogni token, perché un refresh può restringerli; quelli del consenso sono il tetto.
- Revoca standard su `/revoke` (RFC 7009).

**Risorsa e audience** (RFC 8707). La `resource` viaggia dalla richiesta di autorizzazione fino al token. `/authorize` la richiede (la specifica obbliga i client a mandarla) e accetta maiuscole in schema e host; sulla richiesta di token è facoltativa, ma se c'è deve coincidere. `/mcp` rifiuta un token senza risorsa o con una risorsa diversa dalla propria: è il primo obbligo di sicurezza della specifica, e va controllato esplicitamente. I metadati della risorsa stanno sia in `/.well-known/oauth-protected-resource/mcp` sia nella radice `/.well-known/oauth-protected-resource`, che i client provano dopo.

**Risposte di errore.** Un 401 porta `WWW-Authenticate` con `resource_metadata` e `scope`: senza `scope` alcuni client non avviano il login. Un permesso mancante dà 403 con `error="insufficient_scope"` e tutti i permessi necessari in una volta sola.

**Utente.** Il server di autorizzazione non sa se un utente è ancora attivo: lo controlla la risorsa a ogni richiesta, e un token valido di un utente disattivato riceve 401. Disattivare un utente revoca i suoi consensi nella stessa transazione.

**Verso il server MCP.** `backend/app/oauth/resource.py` è tutto ciò che `/mcp` usa: `verify_access_token` (scadenza con l'ora dell'applicazione, revoche, client ritirato, risorsa esatta, utente attivo), `missing_scopes`, le risposte 401 e 403 con i loro `WWW-Authenticate`, e `PiezoTokenVerifier` per il protocollo `TokenVerifier` dell'SDK.

**Pagina.** La schermata di consenso mostra nome e logo (solo HTTPS, e solo se il sito lo concede alla pagina isolata), il sito che identifica il client o l'avviso che il nome non è verificato, l'host a cui torna la risposta con un avviso se è loopback, e i permessi: la lettura viene con qualunque accesso, la modifica si può togliere. Il pannello "Client collegati" (pulsante "Client" nella barra) elenca i consensi ancora vivi e li revoca.

## Permessi

- `patch:read`: catalogo, patch dal vivo, schede Studio, cronologia, sessione, controllo della patch, elenco della libreria, render offline della patch dal vivo e momenti salvati con le loro misure e i giudizi.
- `patch:write`: operazioni, annulla e ripeti, nota di prova, disposizione, apertura e salvataggio. Implica `patch:read`.

Le implicazioni si espandono quando si emette il token. Il server pubblica l'insieme completo; si restringe nella pagina di consenso.

## Trasporto

- `/mcp` deve rispondere esattamente su quel percorso. Se il routing lo monta come prefisso, la richiesta senza barra finale va rediretta con un 307, che conserva il POST; con 301 o 302 diventa una GET, e se la pagina ha un catch-all risponde con HTML. Qui `/mcp` è una route esatta dell'app FastAPI e `/mcp/` risponde 307 verso l'URL canonico della risorsa.
- Protezione dal DNS rebinding: l'elenco degli host ammessi contiene sia `host` sia `host:*`. Dietro un proxy che manda la porta esplicita, un elenco con il solo nome risponde 421 in testo semplice a ogni richiesta, e il client lo legge come un guasto del trasporto. L'host viene da `PUBLIC_URL`; le origini ammesse sono quella di piezo e `MCP_ALLOWED_ORIGINS` (di default MCP Inspector su `localhost:6274`). Anche il proxy di sviluppo passa l'`Host` com'è, come Caddy: con l'abbreviazione di Vite diventerebbe `127.0.0.1:4691` e ogni richiesta avrebbe 421.
- Ordine dei controlli (`backend/app/mcp/endpoint.py`): host e origine, poi il token (401), poi i permessi (403), poi il trasporto dell'SDK. Il 403 si decide leggendo il corpo JSON-RPC: una `tools/call` di un tool di scrittura senza `patch:write` riceve `insufficient_scope` con tutti i permessi necessari, così il client può chiedere all'utente di allargare l'accesso invece di fallire dentro il tool. Il middleware di autenticazione dell'SDK non si usa: il suo 401 non ha `scope` e il suo 403 non sa quale tool chiama la richiesta. Lo stesso controllo si ripete dentro ogni tool.
- Senza stato: l'SDK serve il protocollo 2026-07-28 una richiesta alla volta, e i client della stretta di mano precedente ricevono un trasporto nuovo per ogni richiesta (`stateless_http`), con risposte JSON. Un riavvio non fa cadere nessuna sessione MCP.
- CORS su `/mcp` per MCP Inspector, che gira in una pagina: qualunque origine (il token viaggia nell'header, nessun cookie), qualunque header richiesto (il protocollo nuovo manda header `Mcp-Param-*` con il nome degli argomenti), ed esposti `WWW-Authenticate`, `Mcp-Session-Id`, `MCP-Protocol-Version`. Il corpo è limitato a 1 MiB (413).

## Tool

- Argomenti sconosciuti rifiutati, con `additionalProperties: false` visibile in `tools/list`. Per un chiamante che è un modello, il caso peggiore è un argomento sbagliato ignorato in silenzio, con un risultato diverso da quello chiesto e nessun errore. L'SDK di suo li ignora: `strict_tool` (`backend/app/mcp/server.py`) rifà il modello degli argomenti con `extra="forbid"` e ne ricava lo schema, e nelle operazioni il campo `op` è dichiarato obbligatorio.
- Ogni scrittura accetta una chiave di idempotenza scelta dal client: ripetuta dopo una risposta persa, l'operazione non si applica due volte. La chiave finisce in `patch_change.request_id` con il prefisso del client OAuth (`mcp:<oauth_client.id>:<chiave>`), così due client che scelgono la stessa chiave non si toccano; vale anche per annulla e ripeti. La risposta a una ripetizione dice `already_applied` e riporta la versione della modifica originale.
- Le scritture passano dalle stesse operazioni della UI, in gruppi che sono un solo passo di annulla, e restano nella cronologia con il client che le ha fatte.
- Ogni scrittura che diventa una modifica della patch (`apply_operations`, `add_module`, `arrange`, `undo`, `redo`, `open_patch`) accetta una `note` facoltativa: il perché, una frase breve nella lingua dell'utente, al più 160 caratteri. Finisce in `patch_change.note`, arriva alle pagine nella `change` e torna in `get_history`; la pagina la mostra nell'avviso. `save_patch` e `play_test_note` non hanno nota, perché non sono modifiche.
- Errori leggibili dal modello: cosa non va e cosa fare, con gli stessi messaggi delle operazioni.
- Il testo di istruzioni del server spiega il modello mentale: patch, moduli, prese, operazioni, che ogni modifica si vede e si annulla, che il modello sente in numeri con `render_patch` e che i momenti giudicati dall'utente sono i suoi esempi.

**Elenco.** Lettura (`patch:read`):
- `get_catalog`: i tipi di modulo con nome di carattere, tipo tecnico, gergo, famiglia, comportamento, parametri (intervallo, default, unità), prese, ognuna con il segnale che porta o si aspetta (`audio`, `control`, `gate`), e ingombro (`footprint`: larghezza, altezza e centro di ogni presa in px del canvas, per la prima istanza), più il significato di famiglie, comportamenti e segnali, e che collegare segnali diversi è permesso. Il colore dei cavi non è un'operazione: dalla patch v2 lo decide il segnale, e `connect` non ha più `color`.
- `get_patch`: la patch dal vivo, la sua versione, il documento (`{id, name, dirty}`), lo stato delle pile, il riquadro di ogni modulo sul canvas (`boxes`: x, y, larghezza, altezza) e un riassunto leggibile (moduli con il nome, cavi, se suona da sola o con la tastiera, se manca l'uscita).
- `get_study_page`: una pagina di Studio in Markdown italiano, la stessa della pagina: la scheda di un tipo di modulo (`osc`), una pagina della guida (`segnali`) o `index`, l'elenco di tutte le pagine con id, titolo e riassunto. Un solo tool per tutto Studio: i collegamenti dentro le pagine (`[I segnali](segnali)`) sono gli stessi id. La pagina si cerca fra gli id noti (ordine della guida in `engine/modules/docs/guide/order.json`, tipi del catalogo), mai componendo un percorso.
- `get_history`: le modifiche più recenti con tipo (modifica, annulla, ripeti), autore (la pagina o il client per nome), ora, operazioni e nota, a pagine con `before_version`.
- `get_session`: cosa succede intorno alla patch: quante pagine sono aperte, se l'audio è acceso su almeno una, le note tenute (l'unione delle pagine, dal messaggio `presence` di [live-session](live-session.md)), il documento, la versione e le pile.
- `check_patch`: il controllo statico, senza render (`backend/app/patch/check.py`): nessuna uscita, uscita senza niente collegato, nessuna sorgente di suono che arriva all'uscita, moduli senza cavi o fuori dal percorso verso l'uscita, guadagno, volume o livello a zero sul percorso, una Valvola chiusa perché il suo ingresso di controllo è vuoto, un sequencer con tutti i passi spenti, cavi fra segnali diversi (informativo, è permesso), una tastiera senza pagine aperte. Ogni risultato ha gravità (`error`: non si sentirà niente; `warning`; `info`), codice, moduli, messaggio e correzione suggerita. Le istruzioni del server lo indicano come il primo controllo dopo una modifica, seguito da `render_patch`.
- `list_patches`: le patch salvate dell'utente (id, nome, ultimo salvataggio, se è il documento aperto, tipi dei moduli) e le demo (id, titolo, descrizione), più il documento aperto.
- `render_patch`: renderizza la patch dal vivo con lo stesso `engine.wasm` della pagina, come un momento (motore nuovo, note dal tempo 0; [moments](moments.md) #Il render), e ne misura le feature. Argomenti facoltativi: le note (`time_s`, `note`, `velocity`, `duration_s`, come nei momenti; senza, una nota di prova, il do centrale tenuto un secondo; `[]` per nessuna), la durata (fino a 60 s; senza, la fine dell'ultima nota più 2 s, o 4 s senza note) e il tempo inteso. Restituisce alcune frasi da leggere per prime (`hearing`: silenzio, clipping, livello, brillantezza, altezza, tonalità, attacco, tempo), tutte le feature e la guida di ogni valore con la sua unità (`guide`), e avvisa se nessuna Tastiera collegata ha sentito le note. Non salva niente e l'utente non sente niente: per questo è una lettura. Un render alla volta per processo, in un thread, come quelli della pagina.
- `list_moments`: i momenti salvati dall'utente, i più recenti prima, a pagine con `before`, ognuno con le misure principali dell'ultimo render e l'ultimo giudizio (valenza, attivazione, parole, nota). La descrizione dice al modello che quei giudizi sono gli esempi migliori di cosa l'utente sente in un suono.
- `get_moment`: un momento intero: la patch com'era (JSON e riassunto leggibile), le note, ogni render con tutte le feature (`current_engine` falso se è di un motore più vecchio) e ogni giudizio. Un client MCP non salva momenti né giudizi: sono il gesto dell'utente nella pagina.

Scrittura (`patch:write`):
- `apply_operations`: le operazioni della UI, in ordine, tutto o niente, un passo di annulla; `expected_version` facoltativa per il confronto stretto.
- `add_module`: un modulo, con l'id libero (`<carattere>-<n>`) e una posizione libera accanto a `near` o a destra della patch. Esiste perché un modello sbaglia facilmente proprio l'id libero e la posizione che non copre altri moduli; per collegare e regolare si usa `apply_operations`. Nessun'altra scorciatoia: sarebbero doppioni delle operazioni.
- `undo`, `redo`: sulla pila unica della patch. Con `expected_version` l'annulla si rifiuta se dopo la modifica del client ne è arrivata un'altra: è il modo per togliere solo la propria.
- `play_test_note`: chiede alle pagine aperte dell'utente di suonare una nota breve sulle tastiere della patch, come un tasto premuto, perché la senta l'utente; per misurare il suono il modello usa `render_patch`. È un messaggio del canale dal vivo (`test_note`), non una modifica: non entra in cronologia e non ha chiave di idempotenza. Se nessuna pagina è aperta, o la patch non ha una tastiera, il risultato lo dice.
- `arrange`: dispone i moduli per flusso del segnale, come "Disponi" nella pagina (`backend/app/patch/arrange.py`): colonne da sinistra a destra (sorgenti e tempo, poi suono, timbro, dinamica, l'uscita sempre ultima), in ogni colonna i moduli impilati senza sovrapposizioni, a partire dall'angolo in alto a sinistra della patch. Deterministica: la stessa patch dà la stessa disposizione in qualunque ordine siano i moduli. Si applica come `move_module` in una sola modifica, sulla versione su cui è stata calcolata; se è già in ordine non scrive niente.
- `open_patch`: apre una patch salvata (diventa il documento), una demo o la patch di un momento (`moment_id`, da `list_moments`; tutte e due senza nome, con il loro titolo) con una modifica `replace_patch`. Sopra modifiche non salvate non apre e lo dice nel risultato, con il documento: il modello chiede all'utente e richiama con `discard_unsaved: true`, oppure salva prima.
- `save_patch`: senza `name` sovrascrive il documento aperto (rifiutato se la patch è senza nome); con `name` salva come patch nuova, figlia del documento aperto, con `origin` `llm`, e la apre. Le istruzioni dicono di salvare solo quando l'utente lo chiede o è d'accordo: la libreria è sua.

**Patch che non c'è ancora.** Le letture rispondono con uno stato vuoto e una spiegazione. La prima scrittura crea la patch dal vivo da una patch vuota, nella stessa transazione, e le pagine aperte ricevono uno `snapshot`. Non dalla prima demo: chi arriva dall'MCP sta già costruendo qualcosa.

**Ingombri.** La dimensione di un modulo sul canvas e la posizione delle sue prese vivono in un posto solo, `backend/app/patch/footprint.py`, ricavate da come la pagina disegna il dispositivo (colonne dei controlli, altezze fisse di manopole e interruttori, interlinea dei font, l'id che va a capo se non ci sta). Le usano `add_module` per il posto libero, `arrange`, `get_patch` e `get_catalog`. Il test E2E `frontend/e2e/footprint.spec.ts` disegna un modulo per tipo e confronta la pagina con `/api/live/footprints` entro 1 px: chi cambia il disegno di un dispositivo aggiorna la formula nello stesso commit.

**Scritture.** Passano dal servizio della pagina (`backend/app/mcp/live.py`): stesso lock del canale dal vivo, una riga di `patch_change` con `actor` `llm`, `client` `oauth:<client_id>` e `oauth_client_id`, poi la `change` a tutte le schede dell'utente con il nome del client (`client_name`).

**Pagina.** Una modifica di un client MCP mostra un avviso breve in basso, lo stesso degli altri avvisi, con il nome del client, cosa ha fatto ("Claude Code ha aggiunto Cristallo") e la sua nota, e Annulla finché è l'ultima modifica. La nota di prova si suona sulle tastiere solo con l'audio acceso; altrimenti l'avviso dice di accenderlo. Canvas e menu non cambiano.

## Collegare un client

- Claude Code: `claude mcp add --transport http piezo https://synth.esse.dev/mcp` (in locale `http://localhost:4690/mcp`, con `make dev` acceso), poi `/mcp` dentro Claude Code per fare il login: si apre la pagina di consenso.
- MCP Inspector: `npx @modelcontextprotocol/inspector`, trasporto Streamable HTTP, URL come sopra, connessione diretta dalla pagina; il flusso OAuth parte dal pulsante di autenticazione. In produzione l'origine dell'Inspector (`http://localhost:6274`) è già fra quelle ammesse.

## Test

- Postgres vero per tutto ciò che ha rami SQL: cascata delle revoche, codici riusati, client ritirati. Un archivio finto lascerebbe passare rami mai eseguiti.
- I tool intorno alla patch (`backend/tests/test_mcp_session.py`): nota salvata, trasmessa e in cronologia, `get_session` con la presenza di una pagina, `check_patch`, `arrange` con la sua idempotenza, `list_patches`, `open_patch` sopra modifiche non salvate, `save_patch` sul documento e come patch nuova. Disposizione, controlli e ingombri hanno test puri in `backend/tests/test_layout_and_checks.py`. Render e momenti (`backend/tests/test_mcp_moments.py`) con un token di sola lettura: `render_patch` con la nota di prova, con note scelte e su una patch senza Tastiera collegata, le stesse misure del render di un momento salvato, `list_moments` a pagine e `get_moment` con giudizi, mai i momenti di un altro utente.
- Ogni adattamento fatto per un client preciso ha il suo test, che nomina il client.
- La risoluzione DNS dello scaricamento dei metadata document è isolata in una funzione, così i test la sostituiscono senza toccare quella di tutto il processo.
- Confronti di scadenza fatti con l'ora dell'applicazione, non con `now()` del database, che vale l'inizio della transazione.
- E2E con un client MCP vero (Claude Code) e con MCP Inspector, dall'autorizzazione fino a un modulo aggiunto che la pagina mostra e suona. Automatici: in pytest il client ufficiale dell'SDK nei due protocolli (2026-07-28 e stretta di mano), in Playwright un client scritto apposta (`frontend/e2e/mcp-client.ts`) che fa il flusso OAuth con la pagina di consenso, aggiunge un modulo e verifica modulo, avviso e annulla nella pagina. Claude Code e Inspector si provano a mano (vedi Collegare un client).
