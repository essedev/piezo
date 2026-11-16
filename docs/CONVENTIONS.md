# Convenzioni di codice

Regole specifiche di questo progetto. Per gli standard trasversali vedi il CLAUDE.md globale.

## Generali

- Line length: 100
- Filename: kebab-case per il frontend, snake_case per backend e motore
- Identificatori in inglese, testi della UI in italiano
- La patch JSON ha un solo schema, versionato: chi lo cambia alza `schema_version` e aggiorna motore, frontend e backend nello stesso commit

## Motore (C++ e Faust)

- C++20, nessuna dipendenza da framework (né JUCE né Web Audio)
- Un blocco Faust per file in `engine/modules/`; i nomi dei parametri sono quelli che vede l'utente e l'LLM
- Nel percorso audio (`process()`): niente allocazioni, lock, eccezioni o I/O
- Ogni parametro ha un intervallo e un valore di default dichiarati, e viene interpolato per evitare click
- Determinismo bit per bit: stessa patch, stessa sequenza e stesso seed producono gli stessi campioni nel browser e nel backend. Per questo:
  - i render che contano (backend, riferimenti dei test) escono solo da `engine.wasm`, mai da un build nativo
  - niente relaxed SIMD né `-ffast-math`
  - eventi con timestamp al campione esatto; nel browser una sequenza si anticipa di un blocco, così ogni nota cade sul suo campione
  - parametri interpolati per campione, mai per blocco: l'output non dipende dalla dimensione del blocco
  - generatore casuale nostro con il seed nella patch, mai `std::*_distribution`
  - denormali azzerati nel codice: WASM non ha il flush-to-zero della CPU
- Test: render offline confrontati con riferimenti e controlli di proprietà (niente NaN, livelli nei limiti, aliasing sotto soglia); test di identità: stesso hash a blocchi da 128 e da 512, e in Node come in wasmtime

## Backend Python

- Type hints obbligatori
- Async/await per tutto l'I/O; il render offline del motore gira in un worker, non sull'event loop
- Error handling: eccezioni tipizzate tradotte in risposte HTTP nel router
- Max righe per file: ~300

## Frontend React

- Componenti funzionali, mai class
- Custom hooks in `src/features/<nome>/hooks/`
- State management: TanStack Query per lo stato del server, useState per lo stato della UI
- Il thread audio e la UI comunicano solo via SharedArrayBuffer e messaggi del worklet; nessuna logica audio nei componenti
- I pannelli si disegnano dalla definizione dei blocchi; colori, materiali e font stanno nel tema, mai nei componenti
- Ogni manopola: valore visibile al passaggio del mouse, regolazione fine con Shift, doppio clic per il default
- Max righe per componente: ~200
- `cursor-pointer` esplicito sugli elementi interattivi
- Ogni vista gestisce loading, empty, error e success

## Test

- Backend: pytest, integration con DB reale
- Frontend: solo per componenti critici
- E2E: Playwright

## Pulizia

- Niente codice morto, niente commenti TODO senza voce collegata nel backlog
- Nuovo codice rispetta le convenzioni; refactor del vecchio quando si tocca l'area
