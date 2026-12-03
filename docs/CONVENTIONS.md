# Convenzioni di codice

Regole specifiche di questo progetto. Per gli standard trasversali vedi il CLAUDE.md globale.

## Generali

- Line length: 100
- Filename: kebab-case per il frontend, snake_case per backend e motore
- Identificatori in inglese, testi della UI in italiano
- La patch JSON ha un solo schema, versionato: chi lo cambia alza `schema_version` e aggiorna motore, frontend e backend nello stesso commit, con la migrazione dalla versione prima in `migratePatch` (`engine/bindings/js/patch.ts`) e in `migrate_patch` (`backend/app/patch/schema.py`), i casi condivisi in `contracts/migrations/` e una migrazione Alembic che riscrive le patch salvate e le operazioni della cronologia. Le migrazioni Alembic dei dati non importano codice dell'app: copiano le trasformazioni che servono
- Patch v4 (`engine/bindings/js/patch.ts`): una patch salvata porta tutti i parametri di ogni modulo, così un default cambiato nel catalogo non cambia il suono delle patch vecchie; il layout (le posizioni dei moduli) sta in una sezione a parte e non entra mai nel suono. Il colore di un cavo non è nella patch: è il segnale della sua uscita, dal catalogo. Un cavo che finisce su un parametro porta la sua profondità (`amount`), uno che finisce su un ingresso no; le cornici stanno in `layout.frames`, che manca quando non ce ne sono; un tipo di modulo non usa mai lo stesso id per un parametro e un ingresso (lo verifica il catalogo del motore)
- Le demo sono file JSON in `patches/demos/` alla radice, condivisi da pagina e backend: `manifest.json` ne dà ordine, titolo e descrizione, ogni demo è la patch in `<id>.json` (i parametri mancanti prendono il default). La prima è la patch di chi apre piezo la prima volta. Se una demo si muove da sola non si scrive: si ricava dai moduli. Un test le fa suonare col motore e verifica che l'etichetta dica il vero, e che manifest e file coincidano
- Aprire una patch salvata o una demo e iniziarne una nuova passano dal server (`/api/live/open` e `/api/live/new`, `open_patch` per l'MCP): una modifica `replace_patch` che si annulla e cambia il documento (vedi [live-session](features/live-session.md) #Documento). Sopra modifiche non salvate il server rifiuta finché chi chiede non dice di scartarle: la pagina apre la finestra "Modifiche non salvate" (Salva, Non salvare, Annulla) prima di aprire o iniziare un'altra patch, ed è l'unica conferma prima di un cambio di patch, perché è l'unico punto in cui il lavoro dell'utente non sta in nessun documento; anche scartate, le modifiche tornano con un annulla. Niente copie automatiche nella libreria
- Gli id dei moduli sono sempre `<nome di carattere>-<n>` in ASCII minuscolo (`cristallo-1`, `cristallo-2`): non ripetono il tipo tecnico e dicono quale istanza è; sul blocco il sottotitolo è sempre "tipo tecnico · id". I tipi tecnici sono solo in italiano ("orologio"); il termine del gergo, spesso inglese ("clock"), sta in `piezo_jargon` e compare nella scheda Studio
- Ogni modifica alla patch è un'operazione con il suo inverso; un'operazione nuova arriva con il test che la applica e la annulla tornando alla patch di partenza
- Le operazioni hanno due implementazioni, `frontend/src/features/patch/lib/operations.ts` e `backend/app/patch/operations.py`, con gli stessi risultati, gli stessi inversi e gli stessi messaggi di errore. Le tiene allineate `contracts/operations/`: un file JSON per operazione, ogni caso con patch di partenza, operazioni e patch e inverso attesi, oppure l'errore atteso; le patch di partenza con un nome stanno in `contracts/patches/`. Gli stessi file girano in Vitest (`operations.shared.test.ts`) e in pytest (`test_operations_shared.py`), che verificano anche che l'inverso riporti alla patch di partenza. I risultati attesi si scrivono a mano, mai copiandoli dall'output di una delle due implementazioni. Un caso che una delle due non rispetta ancora si salta solo lì, con il motivo
- Lo schema della patch esiste in TypeScript (`engine/bindings/js/patch.ts`) e in Pydantic (`backend/app/patch/schema.py`, modelli stretti: niente campi in più, niente conversioni)

## Motore (C++ e Faust)

- C++20, nessuna dipendenza da framework (né JUCE né Web Audio)
- Un blocco Faust per file in `engine/modules/`, con `declare piezo_label` (nome di carattere), `piezo_kind` (nome tecnico in italiano), `piezo_jargon` (il termine del gergo), `piezo_family` e `piezo_behavior` (valori in `frontend/src/features/catalog/lib/characteristics.ts`, verificati da un test), `piezo_inputs` e `piezo_outputs` (`id=Etichetta:segnale`, con segnale `audio`, `control` o `gate`, dedotto da cosa fa il DSP; i moduli in C++ lo dichiarano nel loro `ModuleType`) e, se serve, `piezo_columns`; i parametri hanno id inglese, che vede l'LLM, ed etichetta italiana in `[label:...]`, che vede l'utente, e davanti al nome il numero d'ordine (`"[0]attack[label:Attacco]..."`): Faust altrimenti li mette in ordine alfabetico, e il pannello segue quell'ordine
- Stereo dove serve: un modulo che lavora sui due lati ha gli ingressi `in` e `in_right` (Sinistra e Destra) e le uscite `left` e `right`, e dichiara `piezo_normals "in_right=in"`: un ingresso scollegato legge quello che nomina, così un suono mono entra da un cavo solo
- Un mixer dichiara `piezo_mixes_voices "true"`: il motore gli somma le voci che riceve e lo fa girare una volta sola, come l'Altoparlante, così gli effetti dopo di lui non si moltiplicano per voce
- Un modulo con un generatore casuale ha un parametro `seed`: il motore lo sposta da sé per ogni voce oltre la prima (Faust in `faust_module.h`, C++ con `set_voice`), così le voci non si ripetono e una voce sola suona come prima
- Ogni tipo del catalogo deve reggere i suoi estremi: `engine/tests/modules` lo suona con un segnale in ogni ingresso, con le manopole al default, al minimo e al massimo, e vuole uscite finite, entro limiti larghi, e non mute al default
- Ogni modulo, Faust o C++, ha la sua scheda in `engine/modules/docs/<tipo>.md`: titolo uguale al nome di carattere, seconda riga il nome tecnico, e ogni controllo e presa spiegato in grassetto. Un test lo verifica
- Nel percorso audio (`process()`): niente allocazioni, lock, eccezioni o I/O
- Ogni parametro ha un intervallo e un valore di default dichiarati, e viene interpolato per evitare click
- Determinismo bit per bit: stessa patch, stessa sequenza e stesso seed producono gli stessi campioni nel browser e nel backend. Per questo:
  - i render che contano (backend, riferimenti dei test) escono solo da `engine.wasm`, mai da un build nativo
  - niente relaxed SIMD né `-ffast-math`
  - eventi con tempo assoluto in campioni: le note cadono sul campione esatto, i cambi di parametro all'inizio del blocco interno da 32 campioni che li contiene; una sequenza si accoda in anticipo con i suoi tempi, gli eventi dal vivo usano l'istante corrente
  - parametri interpolati per campione dopo il cambio, mai a gradino
  - l'output non dipende dal buffer dell'host: il motore lavora sempre a blocchi interni da 32 campioni, e una retroazione ritarda sempre di un blocco interno
  - generatore casuale nostro con il seed nella patch, mai `std::*_distribution`
  - denormali azzerati nel codice: WASM non ha il flush-to-zero della CPU
- Test: render offline confrontati con riferimenti e controlli di proprietà (niente NaN, livelli nei limiti, aliasing sotto soglia); test di identità (`engine/tests/identity`): stesso hash con buffer da 1 a 4096 campioni, e in Node come in wasmtime

## Backend Python

- Type hints obbligatori, mypy strict
- Layout per feature in `backend/app/<feature>/` (`models.py`, logica pura, `service.py` per ciò che tocca il database); `app/core` per settings e database
- Async/await per tutto l'I/O; il render offline del motore gira in un worker, non sull'event loop
- Error handling: eccezioni tipizzate tradotte in risposte HTTP nel router
- Max righe per file: ~300

## Frontend React

- Componenti funzionali, mai class
- Custom hooks in `src/features/<nome>/hooks/`, logica pura in `src/features/<nome>/lib/`
- State management: TanStack Query per lo stato del server, useState per lo stato della UI
- Il thread audio e la UI comunicano solo via SharedArrayBuffer e messaggi del worklet; nessuna logica audio nei componenti
- I pannelli si disegnano dalla definizione dei blocchi; colori, materiali e font stanno nel tema, mai nei componenti
- Ogni manopola: valore sempre visibile, trascinamento verticale con Shift per la regolazione fine, frecce da tastiera, doppio clic per il default
- Max righe per componente: ~200
- `cursor-pointer` esplicito sugli elementi interattivi
- Ogni vista gestisce loading, empty, error e success
- Una funzione che l'utente può non volere (un pannello, una vista, un modo di lavorare) nasce spegnibile: va in `FEATURES` (`src/features/preferences/lib/features.ts`), e da spenta sparisce da menu, barre, menu contestuali e home, non resta disabilitata in grigio

## Test

- Backend: pytest, integration con DB reale
- Frontend: solo per componenti critici
- E2E: Playwright

## Pulizia

- Niente codice morto, niente commenti TODO senza voce collegata nel backlog
- Nuovo codice rispetta le convenzioni; refactor del vecchio quando si tocca l'area
