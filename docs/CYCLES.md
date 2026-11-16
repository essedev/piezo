# Cicli

Log delle unità di lavoro chiuse, dalla più recente. Tiene gli ultimi ~15 cicli; i più vecchi vanno in `docs/archive/`.

## Ciclo 4: backend online e sessione dal vivo (M3)

**Obiettivo**: portare piezo online con account per utente e fare del backend il padrone della patch dal vivo, pronto per i client MCP di M4.

**Fatto**:

- Cavi come tubi di luce, con impulsi che vanno dall'uscita all'ingresso mentre si suona. Workspace e canvas divisi in hook e pezzi, con lo stato della patch dietro un'interfaccia di sessione che il server ha poi sostituito.
- Backend FastAPI con Postgres: prima migrazione (`user`, `live_patch`, `patch_change`, `patch`), modelli Pydantic della patch v1 e operazioni con i loro inversi anche in Python, sul catalogo letto dallo stesso `engine.wasm`. Casi condivisi in `contracts/`, eseguiti da Vitest e da pytest: hanno trovato un `replace_patch` che in TypeScript accettava qualunque patch.
- Account a registrazione chiusa: sessioni della pagina lato server in un cookie HttpOnly, password argon2, limite ai tentativi di login nel database, controllo dell'`Origin` sulle richieste non sicure, comando per creare, cambiare password e disattivare gli utenti, schermata di login davanti al workspace.
- Protocollo della sessione dal vivo scritto prima del codice ([features/live-session.md](features/live-session.md)), poi realizzato: il server applica ogni modifica sulla patch corrente, tiene una pila di annulla condivisa in `patch_change` (sopravvive ai riavvii), raggruppa le modifiche continue e le trasmette a tutte le schede dell'utente via WebSocket. La pagina applica subito le sue modifiche, riapplica quelle in attesa su ogni cambio confermato, si riconnette e le rimanda; le sessioni revocate chiudono i loro canali.
- "Le mie patch" sul server (`/api/patches`), per utente, con validazione e soft delete; le copie rimaste nel browser migrano una volta sola.
- Stack di produzione: un'origine sola dietro Caddy (HTTPS, COOP/COEP), immagine del backend senza root, migrazioni come servizio a parte, `engine.wasm` compilato una volta per pagina e backend; `make prod-smoke` lo prova da capo a fondo in locale.

**Decisioni**:

- Il server applica le modifiche sulla versione corrente, senza rifiutarle per versione diversa; una sola pila di annulla per patch, condivisa da tutti gli autori, scartato l'annulla per autore ([features/live-session.md](features/live-session.md)).
- Sessione della pagina lato server, scartato il JWT che non si revoca ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- In produzione un'origine sola dietro Caddy e il motore compilato nelle immagini, scartato il file compilato sul Mac ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).

**Prossimo passo**: M4 (MCP con OAuth e messa online). La tastiera MIDI vera resta da provare a mano.

## Ciclo 3: uno strumento da suonare e il piano per l'online

**Obiettivo**: prima del backend, rendere piezo uno strumento che si suona e si capisce anche senza essere musicisti; poi fissare come va online, con account e MCP protetto.

**Fatto**:

- Moduli disegnati come dispositivi piatti, larghi in unità, con manopole e fascia di jack; cavi come corde Verlet con spinotti, appese sopra i moduli, con il colore salvato nel layout della patch. Tema minimal tech (neutri quasi neri, accento arancione, Geist servito in locale per via di COEP), pannelli tinti col colore della famiglia, luce dall'alto.
- Modalità immersiva a tutta finestra con pannelli flottanti, senza schermo intero del browser; menu del tasto destro per modulo, cavo e spazio vuoto; nuova operazione `set_cable_color`; Shift per la regolazione fine delle manopole.
- Moduli che suonano da soli: Pendolo (orologio), Carillon (sequenziatore a 8 passi), Dado (valori casuali con seed); deriva lenta e deterministica del Cristallo. Faust passa a `-ftz 1`.
- Nomi di carattere accanto al tipo tecnico in italiano, termine del gergo in `piezo_jargon`; id dei moduli `<nome di carattere>-<n>`. Ogni modulo ha la scheda di studio in `engine/modules/docs/`, mostrata nel pannello Studio e verificata da un test.
- Famiglie e comportamenti dei moduli: palette raggruppata per famiglia, LED per i moduli attivi e dal vivo, etichetta "si muove da solo" ricavata dai moduli.
- Menu Modelli con sei patch di partenza in JSON, ognuna su un'idea, suonate dal motore in un test. Sostituire la patch sfuma l'audio, salva una copia in "Le mie patch" e si annulla (`replace_patch`); pulsante di stop.
- Piano per M3 e M4: piezo online con account a registrazione chiusa, backend padrone della patch dal vivo con le operazioni anche in Python, MCP sulla specifica 2026-07-28 con OAuth 2.1 nel backend. Schema DB in bozza e requisiti di dettaglio in [features/mcp.md](features/mcp.md).

**Decisioni**:

- Moduli con nome di carattere, tipo tecnico italiano e scheda di studio; famiglia e comportamento dichiarati da ogni modulo ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Online e con account per utente fin da M3, scartata la password unica; backend padrone della patch, scartato il browser padrone con il backend come ponte; server di autorizzazione OAuth nel backend, scartato un fornitore di identità esterno (tutte in [ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Sostituire la patch non chiede mai conferma: salva una copia e si annulla ([CONVENTIONS.md](CONVENTIONS.md) #Generali).

**Prossimo passo**: M3 (backend online e sessione dal vivo). La tastiera MIDI vera resta da provare a mano.

## Ciclo 2: canvas e operazioni (M2)

**Obiettivo**: modificare la patch su un canvas illimitato mentre il motore suona, con un livello di operazioni che servirà anche all'MCP.

**Fatto**:

- Piano rivisto prima di partire: UI su canvas illimitato, un solo livello di operazioni per UI e MCP, MCP sulla sessione dal vivo, polifonia sui cavi; roadmap riordinata (canvas, MCP dal vivo, libreria, ciclo creativo).
- Patch v1 (`engine/bindings/js/patch.ts`) con `schema_version`, tutti i parametri di ogni modulo e il layout separato dal suono.
- Operazioni (aggiungi, rimuovi e sposta un modulo, collega, scollega, imposta un parametro) con il loro inverso e l'autore; cronologia con annulla e ripeti; salvataggio locale, importa ed esporta in JSON. Test Vitest su operazioni e cronologia.
- Motore che accetta modifiche al grafo mentre suona: i moduli che restano tengono lo stato, calcoli e somme seguono il rango degli id. Il test di identità verifica che una patch suoni uguale in qualunque ordine sia costruita, con retroazione e ingressi sommati.
- Canvas con React Flow derivato dalla patch: moduli trascinabili, cavi, palette. La struttura arriva al worklet come messaggio con numero di generazione, i parametri passano dalla coda. E2E che modifica dal canvas la patch che il motore suona.
- `make install` controlla tutti i tool e installa Chromium per Playwright.

**Decisioni**:

- Una patch salvata porta tutti i parametri, così un default cambiato nel catalogo non cambia il suono delle patch vecchie ([CONVENTIONS.md](CONVENTIONS.md) #Generali).
- Ordine di calcolo e di somma per rango degli id, non per storia delle modifiche; le modifiche dell'LLM si applicano subito invece di passare da proposte da accettare; polifonia sui cavi invece di duplicare il grafo per voce (tutte in [ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).

**Prossimo passo**: M3 (sessione dal vivo e MCP). La tastiera MIDI vera resta da provare a mano.

## Ciclo 1: progettazione e motore minimo suonabile (M1)

**Obiettivo**: un motore che suona nel browser e si può renderizzare identico fuori dal browser, con lo scaffold di `engine/`, `frontend/` e Makefile.

**Fatto**:

- Documentazione di progetto ed esplorazione della skin della UI, archiviata in [features/ui-skin.md](features/ui-skin.md).
- Spike sul determinismo: un build nativo arm64 diverge dal WASM dal primo campione (errore intorno a -30 dB su un blocco con retroazione non lineare), lo stesso WASM in Node e in wasmtime dà lo stesso hash.
- Motore C++20 compilato in `engine.wasm`: oscillatore, filtro ladder, inviluppo e VCA in Faust, tastiera monofonica e uscita in C++, grafo a blocchi interni fissi da 32 campioni. Binding JS e Python (wasmtime).
- Test di identità in `engine/tests/identity`: stesso hash con buffer da 1 a 4096 campioni, in Node come in wasmtime, più controlli su campioni finiti e livelli.
- Pagina Chrome: `engine.wasm` in un AudioWorklet, note e parametri su una coda lock-free in SharedArrayBuffer, pannelli disegnati dal catalogo del motore, tastiera del computer e Web MIDI, latenza e livello a schermo. E2E Playwright che suona una nota in Chromium.
- Makefile con i target standard.

**Decisioni**:

- Un solo `engine.wasm` per browser e backend, scartato il modulo nativo con nanobind (vedi [ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Blocchi interni fissi da 32 campioni, con la retroazione ritardata di un blocco: l'output non dipende dal buffer dell'host ([CONVENTIONS.md](CONVENTIONS.md) #Motore).
- Tastiera monofonica con priorità all'ultima nota; la polifonia resta aperta nel [BACKLOG](BACKLOG.md).

**Prossimo passo**: M2 (canvas e operazioni). Ascolto verificato; la tastiera MIDI vera resta da provare.
