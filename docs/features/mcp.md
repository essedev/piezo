# MCP con OAuth

Stato: in corso in M4 (vedi [ROADMAP](../ROADMAP.md)). Il server di autorizzazione è fatto (`backend/app/oauth/`); server MCP e tool sono da fare. Il perché delle scelte di fondo è in [ARCHITECTURE.md](../ARCHITECTURE.md) #Decisioni chiave; qui stanno i requisiti di dettaglio, compresi quelli che la specifica dà per scontati e che i client veri mettono alla prova.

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

- `patch:read`: catalogo, patch dal vivo, schede Studio, cronologia.
- `patch:write`: operazioni, annulla e ripeti, nota di prova. Implica `patch:read`.

Le implicazioni si espandono quando si emette il token. Il server pubblica l'insieme completo; si restringe nella pagina di consenso.

## Trasporto

- `/mcp` deve rispondere esattamente su quel percorso. Se il routing lo monta come prefisso, la richiesta senza barra finale va rediretta con un 307, che conserva il POST; con 301 o 302 diventa una GET, e se la pagina ha un catch-all risponde con HTML.
- Protezione dal DNS rebinding: l'elenco degli host ammessi contiene sia `host` sia `host:*`. Dietro un proxy che manda la porta esplicita, un elenco con il solo nome risponde 421 in testo semplice a ogni richiesta, e il client lo legge come un guasto del trasporto.

## Tool

- Argomenti sconosciuti rifiutati, con `additionalProperties: false` visibile in `tools/list`. Per un chiamante che è un modello, il caso peggiore è un argomento sbagliato ignorato in silenzio, con un risultato diverso da quello chiesto e nessun errore.
- Ogni scrittura accetta una chiave di idempotenza scelta dal client: ripetuta dopo una risposta persa, l'operazione non si applica due volte.
- Le scritture passano dalle stesse operazioni della UI, in gruppi che sono un solo passo di annulla, e restano nella cronologia con il client che le ha fatte.
- Errori leggibili dal modello: cosa non va e cosa fare, con gli stessi messaggi delle operazioni.
- Il testo di istruzioni del server spiega il modello mentale: patch, moduli, prese, operazioni, e che ogni modifica si vede e si annulla.

## Test

- Postgres vero per tutto ciò che ha rami SQL: cascata delle revoche, codici riusati, client ritirati. Un archivio finto lascerebbe passare rami mai eseguiti.
- Ogni adattamento fatto per un client preciso ha il suo test, che nomina il client.
- La risoluzione DNS dello scaricamento dei metadata document è isolata in una funzione, così i test la sostituiscono senza toccare quella di tutto il processo.
- Confronti di scadenza fatti con l'ora dell'applicazione, non con `now()` del database, che vale l'inizio della transazione.
- E2E con un client MCP vero (Claude Code) e con MCP Inspector, dall'autorizzazione fino a un modulo aggiunto che la pagina mostra e suona.
