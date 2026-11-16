# Cicli

Log delle unità di lavoro chiuse, dalla più recente. Tiene gli ultimi ~15 cicli; i più vecchi vanno in `docs/archive/`.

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
