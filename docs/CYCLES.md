# Cicli

Log delle unità di lavoro chiuse, dalla più recente. Tiene gli ultimi ~15 cicli; i più vecchi vanno in `docs/archive/`.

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
