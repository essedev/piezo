# Sub-patch e manopole esposte

Stato: fatto in M9 (S1 sub-patch, S2 manopole esposte, S5 libreria delle voci, storia in [CYCLES](../CYCLES.md) #Ciclo 11). Fatti: patch v4 con definizioni e nomi dei moduli, catalogo della patch, srotolamento in TypeScript e Python con i casi condivisi, motore della pagina e render del backend sulla patch srotolata, operazioni con `definition` e riallineamento delle istanze, MCP, canvas (entrare, uscire, creare da una selezione), manopole esposte (S2), libreria delle voci con "aggiorna dalla libreria" (S5). Il perché nel [concept](../concepts/concept-d-musica.html) #Sub-patch: Patch Test ha 76 moduli, 30 solo per contare il tempo; il kit del teaser è fatto di dodici documenti separati; un agente ricabla oscillatore, inviluppo e filtro a ogni voce.

Una sub-patch chiude un gruppo di moduli in un modulo solo, con le sue prese e poche manopole esposte. Il motore non cambia: pagina e backend srotolano le sub-patch in moduli e cavi prima di passare la patch al motore.

## Il documento (patch v4)

- **Definizioni.** `definitions` (assente quando non ce ne sono, come `layout.frames`) mappa un id (minuscole ASCII come gli id dei moduli) a una definizione: `name` (al più 60 caratteri), `source_patch_id` facoltativo, il legame alla patch salvata da cui viene, mai letto per suonare, e `patch`, una patch intera (moduli, cavi, layout, cornici) che è la sua faccia interna.
- **Istanze.** Un modulo il cui `type` è `sub:<id della definizione>` è un'istanza: `{ "id": "struttura-1", "type": "sub:struttura", "params": { "bpm": 128 } }`. I suoi `params` sono i valori delle manopole esposte. Più istanze della stessa definizione la condividono: cambiare l'interno di una cambia tutte.
- **Copia, non riferimento.** La definizione è una copia dentro la patch, come le tracce dei brani hanno la loro patch: cambiare la patch salvata d'origine non cambia le patch che la usano, e una patch suona sempre come è stata scritta. "Aggiorna dalla libreria" è un'operazione esplicita (`set_definition` con la patch salvata riletta).
- **Prese.** Dentro la definizione, due tipi di modulo che il motore non conosce: `inlet` (Ingresso, un'uscita `out`) e `outlet` (Uscita, un ingresso `in`). Ogni Ingresso è una presa d'ingresso dell'istanza e ogni Uscita una presa d'uscita, con l'id del modulo come id della presa e nell'ordine dei moduli. Il segnale di una presa si ricava: per un'Uscita quello dell'uscita che la raggiunge, per un Ingresso quello del primo ingresso che alimenta (audio se nessuno).
- **Nomi.** Ogni modulo può avere un `label` facoltativo (al più 40 caratteri): su un Ingresso o un'Uscita è il nome della presa, su un'istanza il nome che il pannello mostra al posto di quello della definizione, su un altro modulo il nome scelto dall'utente ("Cassa" invece di "tamburo-1").
- **Manopole esposte** (S2). `macros`, nella patch interna, elenca le manopole della sua faccia: `{id, label, min, max, default, unit, scale, targets}`, `scale` `linear` o `log` come i parametri del catalogo, `targets` una lista di `{module, param, min, max}` su moduli interni. Gli id delle manopole e delle prese d'ingresso stanno nello stesso spazio, come parametri e ingressi nel catalogo, e non si ripetono.

Una patch v4 qualunque può fare da definizione: le sue Uscite, i suoi Ingressi e le sue manopole esposte sono la faccia con cui entra in un'altra patch. Suonata da sola, Ingressi e Uscite non portano niente e le manopole esposte non toccano i parametri: suona come è scritta.

**Perché `sub:<id>` nel tipo e non un campo `definition`.** Il concept proponeva `"type": "subpatch", "definition": "struttura"`. Con il tipo che nomina la definizione, l'istanza ha la stessa forma di ogni altro modulo, e tutto ciò che oggi legge un modulo attraverso il suo tipo (validazione delle operazioni, controllo della patch, ingombri, pannelli, disposizione, riassunti per l'LLM) funziona con un catalogo della patch: il catalogo del motore più una voce sintetizzata per ogni definizione (`patchCatalog` in TypeScript, `patch_catalog` in Python), con prese dagli Ingressi e dalle Uscite e parametri dalle manopole esposte. Con un campo in più, ogni lettura del tipo avrebbe avuto un ramo a parte.

## Srotolamento

`unrollPatch` (`engine/bindings/js/unroll.ts`) e `unroll_patch` (`backend/app/patch/unroll.py`) trasformano una patch v4 nella parte sonora che il motore conosce, con le stesse regole, verificate dai casi condivisi in `contracts/unroll/`:

- I moduli fuori dalle sub-patch restano come sono. Ogni modulo interno di un'istanza diventa un modulo con id `<istanza>/<modulo>` (`struttura-1/pendolo-1`): stabile finché istanza e modulo esistono, così `syncPatch` conserva lo stato dei moduli che non cambiano e il suono non riparte. Il motore ordina calcoli e somme per id ordinati, e l'ordine dei byte ASCII è lo stesso nelle due lingue.
- Gli id della patch srotolata seguono una regola più larga di quella della patch: uno o due segmenti di minuscole ASCII separati da `/`. Una patch non può avere un modulo con `/` nell'id, quindi un id srotolato non coincide mai con uno della patch.
- Ingressi e Uscite spariscono, e i cavi che li attraversano si uniscono: un cavo esterno verso la presa `x` e un cavo interno da `x` a un modulo interno diventano un cavo dal modulo esterno al modulo interno, con la profondità del cavo interno se finisce su un parametro; un cavo interno verso l'Uscita `y` e un cavo esterno da `y` diventano un cavo dal modulo interno a quello esterno, con la profondità di quello esterno. Più cavi nella stessa presa diventano più cavi, che il motore somma come in ogni ingresso. Un Ingresso collegato direttamente a un'Uscita collega i due moduli esterni.
- Due percorsi che danno lo stesso cavo srotolato: verso un parametro le profondità si sommano (oltre 1 è un errore della patch), verso un ingresso è un errore della patch, perché il motore non tiene due cavi uguali.
- Una manopola esposta imposta i suoi parametri interni: la posizione della manopola nella sua corsa (lineare o logaritmica secondo `scale`) diventa la stessa posizione fra `min` e `max` del bersaglio, nella corsa del parametro bersaglio (logaritmica se lo è il parametro); un parametro a passi si arrotonda al passo. Un parametro interno che non è bersaglio tiene il valore scritto nella definizione. Logaritmo ed esponenziale sono scritti con le sole quattro operazioni, nello stesso ordine nelle due lingue: le librerie matematiche di JavaScript e di Python possono differire nell'ultima cifra, e la pagina e il backend devono dare al motore gli stessi numeri.
- Un cavo verso una manopola esposta arriva a tutti i suoi bersagli: un cavo per bersaglio, con la profondità scalata dalla parte di corsa che il bersaglio copre (un bersaglio che copre metà della corsa del suo parametro riceve metà della profondità). È esatto perché il motore somma la modulazione nella corsa della manopola, e la corrispondenza fra manopola esposta e bersaglio è lineare in quella corsa.
- La polifonia viene da sé: dopo lo srotolamento ogni modulo interno prende le voci dal suo cavo, come oggi.

Lo srotolamento restituisce anche come raggiungere i parametri della patch originale nella patch srotolata, per gli eventi nel tempo: un cambio di parametro su `struttura-1.bpm` (una manopola esposta) diventa un cambio per ogni bersaglio, con il valore tradotto; `struttura-1/pendolo-1.bpm` raggiunge direttamente un parametro interno. Lo usano l'automazione di `render_patch` e `render_audio`, le curve dei brani e il richiamo delle scene.

Dove si srotola: nella pagina in `AudioEngine.sync`, prima del confronto di struttura (le manopole esposte diventano eventi sui parametri interni, senza ricostruire il grafo); nel backend in `app/render/engine.py`, prima di ogni render, quindi momenti, `render_patch`, `render_audio` e brani. Il test d'identità resta sulla patch srotolata: il motore non sa che le sub-patch esistono.

## Operazioni

Ogni modifica passa da un'operazione con il suo inverso, in TypeScript e in Python, con i casi in `contracts/operations/`:

- `set_definition {id, definition}` crea o sostituisce una definizione; `remove_definition {id}` la toglie, rifiutata se un'istanza la usa. Come `set_frame` e `remove_frame`.
- Le operazioni su moduli, cavi, parametri, cornici e nomi (`add_module`, `remove_module`, `move_module`, `connect`, `disconnect`, `set_amount`, `set_param`, `set_frame`, `remove_frame`, `set_label`) accettano un campo facoltativo `definition`: si applicano alla patch interna di quella definizione, con le stesse regole. È così che si lavora dentro una sub-patch.
- `set_label {module, label}` dà il nome a un modulo, `""` lo toglie (una stringa e mai `null`, così l'operazione resta uguale nelle due lingue anche dove i campi vuoti si omettono).
- `set_macro {macro}` e `remove_macro {id}`, quasi sempre con `definition`, creano, cambiano e tolgono una manopola esposta. Un modulo mosso da una manopola esposta non si toglie finché la manopola c'è.
- Dopo ogni operazione, una patch con sub-patch deve ancora srotolarsi in qualcosa che il motore suona: un cavo doppio verso un ingresso, o profondità sommate oltre 1, fanno rifiutare l'operazione ("la patch non si può suonare").
- Dopo ogni operazione che cambia la faccia di una definizione (una presa o una manopola tolta o cambiata), le istanze si riallineano nella stessa operazione: le manopole nuove prendono il default, quelle tolte spariscono, un valore fuori dal nuovo intervallo si porta dentro, e i cavi verso prese o manopole che non ci sono più si staccano. L'inverso rimette definizione, valori e cavi, in quest'ordine, così annullare torna esattamente a prima.
- `add_module` con `type` `sub:<id>` aggiunge un'istanza; la definizione deve esistere.
- Creare una sub-patch da una selezione è un gruppo di operazioni, un passo di annulla: `set_definition` (i moduli scelti con i loro cavi interni, un Ingresso per ogni presa che riceve da fuori, un'Uscita per ogni uscita che va fuori, le posizioni portate all'angolo in alto a sinistra), `remove_module` dei moduli scelti, `add_module` dell'istanza dove stavano, `connect` dei cavi esterni alle prese nuove. Le prese che ricevono lo stesso cavo esterno condividono un Ingresso.

## Pagina

- L'istanza si disegna come ogni modulo, dalla sua voce del catalogo della patch: nome (il `label` o quello della definizione), il tipo "sub-patch", le manopole esposte, le prese; la famiglia è quella del modulo interno che suona per primo verso un'Uscita, `sound` se non c'è.
- Doppio clic sull'istanza (o "Apri la sub-patch" dal menu contestuale, o il suo tipo "sub-patch" sul pannello) entra: il canvas mostra la patch interna, con un percorso in alto ("Patch / Struttura") e "Esci dalla sub-patch"; Esc esce. Le modifiche fatte dentro portano `definition` (`frontend/src/features/subpatch/`), e la pagina sente la patch intera mentre si lavora dentro. Oblò e Arcobaleno interni mostrano l'istanza da cui si è entrati. Se l'istanza o la definizione spariscono (un annulla, un altro client) il canvas torna alla patch.
- Dentro una sub-patch il menu contestuale di un modulo ha "Esponi <parametro>" per ogni parametro (una manopola esposta su tutta la corsa, al valore di adesso, con il nome del modulo e del parametro) e "Togli la manopola esposta" per quelli già esposti. Più bersagli per una manopola si danno oggi dall'MCP (`set_macro`).
- Selezionati più moduli (riquadro con Shift), "Crea sub-patch" nel menu contestuale della selezione, o di un modulo solo, chiede il nome e fa il gruppo di operazioni sopra; dentro una sub-patch non c'è, perché non ne contiene altre.
- Isolare i livelli lavora sulla patch: fuori, una sub-patch è un modulo come gli altri, e il motore silenzia i cavi srotolati in cui un cavo è diventato; dentro una sub-patch il pannello Livelli non c'è.
- La palette e il menu del canvas offrono Ingresso e Uscita solo dentro una sub-patch, e fuori le sub-patch della patch come moduli da aggiungere.

## MCP

- `get_catalog` resta il catalogo del motore; `get_patch` riporta le definizioni con la loro faccia (prese e manopole esposte) e, nel riassunto, ogni istanza con il nome della definizione. `get_patch` con `definition` legge la patch interna di una definizione, con riquadri e riassunto come la patch dal vivo.
- `apply_operations` accetta le operazioni nuove e `definition` sulle altre; `add_module` accetta `sub:<id>` e `definition`.
- Le istruzioni del server spiegano quando usare una sub-patch (un blocco che si ripete o che ha senso da solo, come il conteggio del tempo o una voce di batteria), le prese, le manopole esposte e che l'interno è condiviso fra le istanze.

## Libreria delle voci (S5)

Una voce è una patch salvata che può entrare in un'altra come sub-patch: almeno un'Uscita (senza, dentro un'altra patch non si sentirebbe) e nessuna sub-patch dentro, perché non si annidano. Non c'è un tipo o un campo a parte: lo dice la forma della patch (`is_voice`).

- **Inserire.** `insertVoiceOps` (`frontend/src/features/subpatch/lib/voice.ts`) e `insert_voice_ops` (`backend/app/patch/voice.py`), con i casi in `contracts/voices/`: un `set_definition` con la copia della voce (moduli, cavi, layout e manopole esposte; scene e `tempo` restano nella voce, sono di una patch che suona), il nome della voce e `source_patch_id`, poi l'`add_module` dell'istanza. L'id della definizione viene dal nome come in "Crea sub-patch". Se la patch ha già una copia della stessa voce, l'istanza nuova la condivide: una patch tiene una copia sola di ogni voce, e una versione più nuova entra solo aggiornando.
- **Aggiornare dalla libreria.** `refreshVoiceOps` / `refresh_voice_ops`: un `set_definition` con la voce riletta, il nome che la definizione ha nella patch e lo stesso legame; il riallineamento delle istanze fa il resto, in un passo di annulla.
- **Salvare come voce.** La patch interna di una definizione diventa una patch salvata (con le sue prese e manopole al primo livello, che da sola suona come è scritta), e la definizione prende il legame alla voce appena salvata.

**Il gusto di una voce.** Una voce da sola non si giudica: non ha note, e un Ingresso da solo non suona. I suoi giudizi sono quelli dei momenti e dei render dei brani che l'hanno usata, attraverso una definizione copiata da lei (`source_patch_id` nella patch del momento o nelle tracce del brano) o un momento suonato sulla voce stessa (`moment.patch_id`). Non c'è una tabella a parte: il legame sta già nelle patch giudicate, e una tabella di giudizi delle voci avrebbe chiesto all'utente un gesto in più per un ascolto che ha già giudicato (`backend/app/library/voices.py`). `liked` conta i giudizi con valenza positiva; l'elenco mette prima le voci più piaciute.

- **Pagina.** Una funzione spegnibile in `FEATURES` ("Voci"). Nel menu del canvas "Voce dalla libreria…" apre l'elenco (`GET /api/voices`: nome, gusto, prese e manopole) e inserisce la voce dove si è cliccato; sul menu di un'istanza "Aggiorna dalla libreria" (se la definizione viene da una voce) e "Salva come voce" (se ha un'Uscita). Dentro una sub-patch non ci sono (`frontend/src/features/subpatch/components/voice-dialogs.tsx`).
- **MCP.** `list_voices` (the factory's voices in short, by role if asked; the user's own with jacks, knobs and taste; the definition of the live patch that already holds a copy), `get_voice` (the definition, to put in a patch of one's own), `add_voice`, `refresh_voice`, `save_voice`. A patch given as JSON (`create_song`, `set_track`, `render_patch`) takes the default of the exposed knobs it leaves out, as for parameters.

## Factory voices

piezo comes with 32 voices, so a new account has something to compose with: `patches/voices/`, a `manifest.json` (name, role, description, polyphony, the notes it is made for, tags) and a patch file per voice. They are read by `backend/app/library/factory.py`, listed next to the user's own by `list_voices` and `GET /api/voices`, and known everywhere by `factory:<id>`, the `source_patch_id` of their copies: the taste, "Aggiorna dalla libreria" and `refresh_voice` work as for a saved voice.

- **One face.** Inlets `pitch`, `gate`, `velocity`; outlets `left`, `right`; three to five knobs, all from 0 to 1. Whoever knows one knows them all, and swapping the voice of a track keeps its notes.
- **One level.** Each is calibrated on a phrase of its role, so that tracks at 0 dB start balanced: a kick at about -22 LUFS, a bass at -25, melodies at -27, pads at -29, hats at -33. The numbers are low on purpose: an instrument's speaker stands at 0.5, which leaves room for a full chord at full velocity, and the song's `loudness_target` brings the level back.
- **Instrument.** `instrument_patch` (`backend/app/songs/instrument.py`) puts a voice between a keyboard and a speaker: modules `keys`, `voice`, `speaker`. A track of a song asks for it with `voice`, `polyphony` and `knobs`; the page with `GET /api/voices/{id}/instrument`. A user's own voice works too, when it has an inlet called pitch or gate (Altezza, Porta); it plays four notes at once unless told otherwise.
- **Tests.** `backend/tests/test_factory_voices.py` plays every voice over its range, soft and hard, with a full chord, with each knob at both ends: it must sound, end, follow velocity, never clip, and sit at the level of its role. A new voice needs its entry in the manifest and passes there.

## Limiti

- Un livello solo: una definizione non contiene istanze di altre definizioni e non ha `definitions` sue (in [BACKLOG](../BACKLOG.md)). Lo srotolamento e gli id a due segmenti restano semplici, e le patch reali (Patch Test, il kit del teaser) chiedono blocchi affiancati, non annidati.
- Al più 32 definizioni per patch. La patch srotolata ha lo stesso limite di moduli del motore: una sub-patch non lo aggira.

## Migrazione

La v4 aggiunge `definitions`, `label` sui moduli e `macros`; una patch v3 è una v4 senza niente di questo, e la migrazione cambia solo `schema_version`. Le scene arrivano nella stessa v4 ([scenes](scenes.md)). Migrazione Alembic come per la v3 ([DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #Versione della patch): patch dal vivo, salvate, dei momenti, delle tracce dei brani e quelle dentro `replace_patch`.

## Test

- `contracts/unroll/`: i casi dello srotolamento (cavi che attraversano Ingressi e Uscite, prese con più cavi, Ingresso diretto a un'Uscita, manopole esposte lineari, logaritmiche, a passi e con intervalli rovesciati, cavi verso manopole esposte, eventi tradotti, i due errori di cavi doppi), eseguiti in Vitest e in pytest.
- `contracts/operations/`: le operazioni nuove e `definition` sulle vecchie, con il riallineamento delle istanze e gli inversi.
- Identità: una patch con sub-patch srotolata suona bit per bit come la stessa patch scritta a mano senza sub-patch.
- Backend: render di una patch con sub-patch, automazione su una manopola esposta, le operazioni dal vivo e dall'MCP su Postgres vero, la migrazione v3 a v4.
- E2E: creare una sub-patch da una selezione, entrarci, cambiare un modulo, uscire, girare una manopola esposta, annullare tutto.
- `contracts/voices/`: inserire una voce (copia con il legame, istanza che condivide una copia già presente, id già preso, accenti, nome vuoto), aggiornarla tenendo il nome, le patch che non sono voci; in Vitest e in pytest, e in pytest le operazioni si applicano alla patch.
- Backend (`backend/tests/test_voices.py`): quali patch salvate sono voci, il gusto preso da un brano giudicato e da un momento che le usano, `GET /api/voices`; con token veri un agente inserisce una voce due volte, la aggiorna dopo che la voce salvata è cambiata e salva una sub-patch come voce.
- E2E (`frontend/e2e/voices.spec.ts`): inserire una voce dal menu del canvas due volte, cambiarne l'interno e riportarla alla libreria con "Aggiorna dalla libreria", salvarla come voce nuova.
