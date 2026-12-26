# Cicli

Log delle unità di lavoro chiuse, dalla più recente. Tiene gli ultimi ~15 cicli; i più vecchi vanno in `docs/archive/`.

## Ciclo 14: esportare un brano finito

Il teaser di 654 fotogrammi a 30 fps perdeva da 5 a 13 campioni perché il client arrotondava sia i battiti sia il tempo. Con la durata in secondi il mix e le tracce durano 1.046.400 campioni per canale. I brani senza durata in secondi mantengono il calcolo precedente.

Il render del server si avvia anche dalla pagina del brano e dalle bozze. Si scaricano il mix in FLAC e WAV a 24 bit, le tracce in uno ZIP e la versione in loop. Un giudizio conserva il mix per il proprietario e lascia scadere i link pubblici. La verifica della somma delle tracce e del punto di giunzione del loop è in [Brani](features/songs.md).

## Ciclo 13: l'equilibrio del mix misurato dal render

**Obiettivo**: dare all'agente un modo per accorgersi che un mix non è equilibrato. Il primo ascolto delle bozze del teaser e di Berlin minimal, il 4 dicembre 2026, aveva trovato bassi che coprivano tutto e mix troppo piani, e il render non lo diceva.

**Fatto**:

- Misure di equilibrio nel report del render di un brano ([features/songs.md](features/songs.md) #Equilibrio del mix): il volume percepito in LUFS (ITU-R BS.1770-4) e la quota di energia in cinque bande, per il mix e per ogni traccia come si sente nel mix (dopo guadagno, bilanciamento e livello); sul mix gli avvisi `balance` (`bass_heavy`, `dark`, `quiet`, `loud`), ognuno con cosa fare. La pesatura K è applicata per convoluzione con la sua risposta all'impulso, senza un ciclo campione per campione in Python.
- Volume finale: `loudness_target` sul brano (da -24 a -6 LUFS) porta il mix a quel volume prima del limitatore, che con un obiettivo è sempre acceso (al tetto di `limiter_db` o a -1 dBFS); una seconda misura dopo il limitatore corregge il guadagno. In `create_song` e `update_song` (con `no_loudness_target`), nel documento anche in TypeScript; la pagina suona senza.
- Le istruzioni MCP chiedono di bilanciare un mix prima di consegnarlo: guadagno e filtri delle tracce finché gli avvisi spariscono, poi un `loudness_target` intorno a -12 LUFS.
- La guida di Studio sulle famiglie nomina il Rosario (tempo) e il Crocevia (ingressi e uscite).
- Prova (`experiments/teaser-round/balance.py`): una copia di ogni bozza del teaser bilanciata con una regola scritta, come farebbe un agente, poi portata a -12 LUFS; i mix in `out/` accanto ai primi. Il volume è a posto e un po' di bassi se ne va; il suono cupo resta, perché ogni voce melodica di quelle bozze sta sotto i 500 Hz e né il guadagno né un filtro aperto la schiarisce ([BACKLOG.md](BACKLOG.md) #Equilibrio del mix).

**Decisioni** (in [ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave, con livello e limitatore):

- Il volume finale agisce dopo il motore e solo sul mix, prima del limitatore, come livello e limitatore; la pagina non lo applica e per il volume fa fede il render.

**Prossimo passo**: ascoltare le bozze bilanciate accanto alle prime. Per il suono cupo non basta il mix: va provato un giro di bozze nuovo in cui l'agente legge gli avvisi e cambia le patch (forme d'onda, filtri, voci), poi tarare le soglie degli avvisi con i giudizi. Restano gli ascolti del Ciclo 12.

## Ciclo 12: ondata 3, la comodità di produzione (P1-P5, M8b)

**Obiettivo**: scrivere un brano senza i giri della patch unica: ritmi che si ripetono, un kit di batteria su una traccia, entrate e uscite delle tracce, un sequencer con la dinamica, e il brano scritto e suonato nella pagina; da provare con un brano scritto a mano nella pagina.

**Fatto**:

- P1, clip ripetute ([features/songs.md](features/songs.md) #Il documento): `loop_beats` su una clip ripete le sue note fino alla fine della clip, ogni giro taglia le note tenute oltre il suo bordo e l'ultimo lo taglia la fine della clip; le ripetizioni contano nel limite delle note. I brani senza giri suonano campione per campione come prima.
- P2, Crocevia (`router`, smistatore di note, famiglia ingressi e uscite): lascia passare solo le note fra Da nota e A nota, ogni voce di un cavo polifonico per conto suo; un kit di batteria è una traccia con un Crocevia per tamburo.
- P3, mix ([features/songs.md](features/songs.md) #Mix (P3)): `level`, una curva in dB sopra `gain_db` con il fondo come silenzio, a gradini ogni 10 ms come le curve delle manopole; `limiter_db` sul brano, con 5 ms di anticipo, e sotto il tetto nessun campione cambia. Misure, FLAC ed embedding del mix sono dopo il limitatore; le tracce separate restano come le ha suonate il motore.
- P4, Rosario (`pattern`, sequenziatore a 16 passi, famiglia tempo), in C++: per ogni passo nota, acceso, accento, durata come parte del periodo del Clock e probabilità tirata con un seme, uguale nella pagina e nei render; la Velocità vale 1 sugli accenti e Senza accento sugli altri.
- P5 (M8b), il brano nella pagina ([features/songs.md](features/songs.md) #La pagina):
  - La conversione da battiti a secondi anche in TypeScript (`engine/bindings/js/song.ts`), con i casi condivisi in `contracts/songs/` che girano in Vitest e in pytest.
  - La misura (`experiments/song-load/measure.ts`): la traccia più pesante di Berlin minimal costa l'1,2% del tempo reale in blocchi da 128 campioni, sedici tracce il 19,5%; un motore per traccia regge il massimo di 16 tracce.
  - Correzione: le patch delle tracce si scrivono come ogni patch, senza `amount: null` sui cavi verso gli ingressi, che il binding TypeScript rifiutava (la pagina non caricava le patch di un brano).
  - API della pagina: `POST /api/songs`, `GET` e `PUT /api/songs/{id}/document`, il documento intero salvato sopra la versione letta (409 se è cambiato, 422 con ogni problema).
  - Un worklet a parte suona il brano con un motore per traccia, alimentato blocco per blocco come `renderMoment`: un test verifica che ogni caso di `contracts/songs/` suoni identico a `renderMoment`. Somma le tracce per guadagno, bilanciamento e livello, senza limitatore; la patch dal vivo sfuma mentre il brano suona.
  - La schermata del brano, funzione "Brani": sezione nella home, `/brani/<id>` con timeline (clip con le note dei giri, curve, eventi scena) e piano roll su una griglia di sedicesimi; ogni modifica è una funzione pura sul documento, salvata in ordine sulla versione della precedente.
- Prova: l'E2E `frontend/e2e/songs.spec.ts`, eseguito: un brano nuovo, una traccia da una patch salvata, una clip con quattro note, suonato e fermato, ritrovato dopo il ricarico. L'ascolto vero di un brano scritto a mano resta all'utente.

**Decisioni** (tutte in [ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave):

- Il Crocevia è un modulo, scartati due parametri nuovi della Tastiera, che avrebbero chiesto una patch v5.
- Il Rosario è un modulo nativo in C++, come gli altri moduli a passi; scartato Faust.
- Livello e limitatore agiscono dopo il motore e solo sul mix; le tracce separate restano invariate.
- La pagina suona un brano con un motore per traccia in un worklet a parte e somma le tracce come il backend, senza limitatore: per i picchi fa fede il render.
- La pagina salva il documento intero sopra la versione letta (`expected_version`), scartate le operazioni con inverso sul brano.

**Prossimo passo**: gli ascolti dell'utente: un brano scritto a mano nella pagina (ondata 3), i due mix della prova dell'ondata 2, le tre bozze del teaser con G1 e la taratura della soglia di novità (ondata 1). Poi scegliere dal BACKLOG la prossima milestone di codice: i candidati più vicini sono in #Brani nella pagina (suonare da una battuta, trascinare clip e note, scrivere a mano curve, livello e scene, il render del backend chiesto dalla pagina) e la lettura di una patch salvata senza aprirla.

## Ciclo 11: ondata 2, la struttura delle patch (M9)

**Obiettivo**: smettere di cablare a mano patch enormi: chiudere un gruppo di moduli in una sub-patch con poche manopole esposte, cambiare carattere a una patch con le scene invece che con una curva per manopola, e comporre da una libreria di voci già giudicate; da provare rifacendo un brano vero.

**Fatto**:

- S1, sub-patch ([features/subpatch.md](features/subpatch.md)): patch v4 con le definizioni copiate nella patch e il legame alla patch d'origine, istanze di tipo `sub:<id>`, prese Ingresso e Uscita, nomi dei moduli; un catalogo della patch dà a ogni definizione la sua voce. Srotolamento in TypeScript e in Python con i casi in `contracts/unroll/`, nella pagina (`AudioEngine.sync`) e prima di ogni render del backend: una sub-patch suona bit per bit come la stessa patch scritta per esteso. Migrazione dei dati alla v4 e ritorno.
- Operazioni con `definition` per lavorare dentro una sub-patch, `set_definition`, `remove_definition`, `set_label`, con il riallineamento delle istanze quando cambia la faccia di una definizione; nell'MCP `add_module` con `sub:<id>` e `get_patch` con `definition`. Nel canvas entrare con doppio clic, uscire con Esc, creare una sub-patch da una selezione in un passo di annulla.
- S2, manopole esposte: `set_macro` e `remove_macro`, una manopola che muove uno o più parametri interni nel suo intervallo, anche logaritmico o a passi; un cavo verso una manopola esposta arriva a ogni bersaglio con la profondità scalata. Logaritmo ed esponenziale con le sole quattro operazioni.
- S3, scene della patch ([features/scenes.md](features/scenes.md)): `set_scene`, `remove_scene`, `recall_scene` con `morph_s`, `set_tempo`; scivolamento nel worklet a gradini condivisi con il backend (`contracts/glide/`), parametri a scatti sulla battuta successiva del Pendolo; la barra delle scene nella pagina, funzione "Scene".
- S4, scene nei brani: eventi `{beat, scene, morph_beats}` sulle tracce, scivolamento sulla griglia del brano, su una manopola comanda chi è partito per ultimo fra curva ed evento; i brani senza eventi suonano identici.
- S5, libreria delle voci: una voce è una patch salvata con un'Uscita e senza sub-patch; inserirla, aggiornarla dalla libreria e salvare una sub-patch come voce, nella pagina ("Voce dalla libreria…", funzione "Voci") e via MCP (`list_voices`, `get_voice`, `add_voice`, `refresh_voice`, `save_voice`), con i casi in `contracts/voices/`. Il gusto di una voce viene dai giudizi dei momenti e dei brani che l'hanno usata.
- Correzione: le frecce muovono le manopole logaritmiche a passi interi della corsa (sul taglio del filtro non si muovevano).
- Prova (`experiments/patch-test-voices/compose.py`): il brano Berlin minimal letto dalla produzione in sola lettura, rifatto due volte sullo stack di sviluppo via OAuth e MCP veri: tracce piatte con le sue curve, e voci della libreria con eventi scena. Le quattro tracce senza scene identiche bit per bit, il lead entro 0,0 dB per battuta, il riser entro 1,8 dB; 32 punti di curva diventano 10 eventi scena, 54 moduli diventano 16 in cima alle tracce. La prova doveva rifare la patch salvata Patch Test (76 moduli), che un client MCP in sola lettura non legge senza aprirla ([BACKLOG.md](BACKLOG.md) #MCP per agenti che producono musica). I due mix in `out/` per l'ascolto.

**Decisioni** (tutte in [ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave):

- Sub-patch come definizioni copiate nella patch con il legame all'origine, istanze di tipo `sub:<id>` lette da un catalogo della patch; scartati il riferimento alla patch salvata e il tipo generico `subpatch` con un campo `definition`.
- Il motore non conosce le sub-patch: pagina e backend le srotolano con id `<istanza>/<modulo>` e gli stessi numeri, logaritmo ed esponenziale a quattro operazioni.
- Una scena porta la patch ai valori di arrivo, `morph_s` dice solo come arrivarci: annulla, cronologia e salvataggi non dipendono dallo scivolamento.
- In un brano una scena è un evento su una traccia; su una manopola mossa da una curva e da una scena comanda chi è partito per ultimo.
- Il gusto di una voce si ricava dai giudizi dei momenti e dei brani che l'hanno usata; scartata una tabella di giudizi delle voci.

**Prossimo passo**: ascoltare i due mix della prova. Poi chiudere l'ondata 1 con l'orecchio dell'utente (le tre bozze del teaser, G1, la soglia di novità) e aprire l'ondata 3, partendo da P1 (clip ripetute nei brani). Nel BACKLOG la lettura di una patch salvata senza aprirla, che serve anche a rifare Patch Test.

## Ciclo 10: ondata 1, il gusto (G2-G5 e M1)

**Obiettivo**: dopo la diagnosi del 3 dicembre ([concept](concepts/concept-d-musica.html)), dare a piezo il modo di scegliere cosa produrre: misure nel tempo, brani giudicabili, giri di bozze con impegni, un vincolo di novità e il ponte con Motio, da provare rifacendo il teaser di Motio.

**Fatto**:

- Piano: perimetro del prodotto (musica elettronica strumentale con un agente) e tre ondate in ROADMAP; schede di [sub-patch](features/subpatch.md) e [scene](features/scenes.md) scritte prima del codice dell'ondata 2.
- G2, misure nel tempo ([features/moments.md](features/moments.md) #Misure nel tempo): feature versione 2 con gli istanti degli attacchi, entro 5 ms dalla salita e anche sul primo campione; `render_patch` misura una finestra e una curva per segmento in secondi o battiti, il render di un brano una curva per battuta del mix e un livello per battuta di ogni traccia. `refresh-features` (e `make terra-refresh-features`) rimisura i render di una versione vecchia dal loro audio.
- G3, brani giudicabili: un giudizio va su un momento o su un render di brano, nella stessa tabella; giudicare conserva il render e il FLAC del mix; ogni render di brano porta l'embedding CLAP del mix e il brano tiene l'ultimo. `search_songs` cerca per descrizione o per somiglianza, `list_songs` e `get_song` riportano i giudizi; la pagina ha `/api/songs`, e player e modulo del giudizio prendono qualunque suono.
- G4, bozze ([features/drafts.md](features/drafts.md)): il giro raccoglie le bozze di un intento, ognuna un brano con i suoi impegni e uno stato (proposta, scartata con il motivo, scelta). Tool `start_round`, `create_song` con `round_id`, `discard_draft`, `list_rounds`, `get_round`; le istruzioni del server chiedono bozze invece di un brano solo e nominano i luoghi comuni. Nella pagina la funzione Bozze elenca i giri, fa ascoltare ogni bozza e registra la scelta con un giudizio.
- G5, novità: 1 meno la somiglianza più alta, audio contro audio, fra il mix di una bozza e i brani già fatti; sotto la soglia dell'utente (0,12 finché non la tara nella pagina del giro) la bozza si scarta da sola con il brano a cui somiglia.
- M1, ponte con Motio: un giro prende il foglio dei cue di un video; `fit_tempo` trova tempo e fase della griglia che mettono gli accenti sul battito (sul teaser 112,4 BPM, i tre accenti entro 5 ms, dove senza fase il migliore mancava di 211 ms); ogni render riporta come gli attacchi cadono sui cue, accenti entro mezzo fotogramma. Dal lato di Motio, l'esportazione del foglio dei cue e il controllo degli accenti di una colonna sonora.
- Prova: `experiments/teaser-round/compose.py` compone il teaser come giro di tre bozze (dub minimal, pulsazione half-time scura, 2-step) sui cue, via OAuth e MCP veri sullo stack di sviluppo, e scrive i mix in `out/` per il confronto. Eseguita il 3 dicembre sull'account locale `demo@piezo.local`: tre bozze renderizzate, accenti presi entro 13 ms con la misura di piezo e entro 5 ms con quella di Motio (`check-accents.ts`), mix molto scuri (baricentro fra 88 e 123 Hz). Novità vuota: in quell'account non c'erano brani fatti con cui confrontare.

**Decisioni**:

- Il gusto si costruisce per giri di bozze con impegni diversi dichiarati e scelte dall'utente, composte da un client MCP; scartati il brano unico per richiesta e un LLM dentro piezo da subito ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Una sola tabella di giudizi per momenti e render di brani; scartata una tabella a parte per i brani ([features/drafts.md](features/drafts.md) #Brani giudicabili (G3)).
- Novità e somiglianza fra brani si misurano audio contro audio; la vicinanza a un intento scritto resta un indizio ([features/drafts.md](features/drafts.md) #Brani giudicabili (G3)).

**Prossimo passo**: chiudere l'ondata 1 con l'orecchio dell'utente: ascoltare le tre bozze (pagina Bozze dello stack locale, o i FLAC in `experiments/teaser-round/out/`) contro `teaser.wav` del generatore di Motio, sceglierne e giudicarne una, tarare la soglia di novità. In parallelo G1, i trenta momenti giudicati dall'utente. Poi l'ondata 2, sub-patch e scene (M9).

## Ciclo 9: ascolto dei livelli, funzioni per account e il brano senza UI (M8a)

**Obiettivo**: ascoltare una patch a pezzi mentre suona, rendere spegnibile ogni funzione opzionale, poi aprire M8 con il brano: un documento che i client MCP arrangiano e renderizzano, senza toccare la patch dal vivo.

**Fatto**:

- Motore: un cavo silenziato legge silenzio dal commit successivo e resta collegato (`set_muted`), una sonda manda una sola uscita all'Altoparlante (`set_probe`); il binding JS li tiene fra una sincronizzazione e l'altra e li toglie nel render di un momento.
- Pagina: il pannello Livelli ricava dal grafo i punti dove i suoni si sommano (un Fiume, l'Altoparlante, un ingresso con più cavi) e dà muto e solo per ciascuno, più "Ascolta qui" su ogni uscita audio. È stato d'ascolto della pagina, mai un'operazione sulla patch; la funzione prende il nome dai livelli per non confondersi con l'ascolto dei render dei momenti.
- Funzioni: la finestra Funzioni in Visualizza accende e spegne Livelli, Momenti e Salvaschermo per account (`user.preferences`, `PUT /api/me/preferences`); una funzione spenta sparisce da menu, barre, menu contestuali e home. Nuova regola: una funzione opzionale nasce in `FEATURES`.
- Piano di M8 in ROADMAP: il brano come documento con la sua `schema_version`, poi timeline e piano roll (M8b), clip lanciati per scene (M8c) e moduli di sequenza.
- Motore: `renderMoment` e `render_moment` accettano cambi di parametro nel tempo accanto alle note, a parità di campione prima dei note off e on, verificati dal caso d'identità `moment.json` (un cambio sul campione di una nota e una rampa di 200). Il binding Python accetta velocity intere dal JSON.
- MCP: `render_patch` e il nuovo `render_audio` suonano anche una patch in JSON o salvata, con l'automazione, senza toccare patch dal vivo e cronologia; `render_audio` consegna un FLAC da un link temporaneo (`audio_file`, `/api/audio/<token>`, 24 ore, al più 1 GiB per utente); `save_patch` con `patch` e `name` salva una patch nuova senza aprirla. Ogni render riporta `samples_sha256`: la discrepanza di rumore vista nella prova del teaser non si è riprodotta, render del server e locale coincidono bit per bit sulle dodici parti.
- M8a, il brano senza UI ([features/songs.md](features/songs.md)): tracce in battiti a un tempo, ognuna con la sua copia della patch, guadagno, pan, clip di note e curve di automazione, in `song` (migrazioni per preferenze, file audio e brani). Ogni traccia si renderizza come un momento lungo quanto il brano, con le curve in gradini ogni 10 ms; il backend somma le tracce con un bilanciamento. Il render è un lavoro in background in `song_render`, seguito con `get_song_render`, con i link al mix e alle tracce separate; un riavvio fa fallire i render interrotti. Tool `create_song`, `update_song`, `set_track`, `remove_track`, `delete_song`, `list_songs`, `get_song`, `render_song`, `get_song_render`, quelli che sostituiscono dichiarati distruttivi.

**Decisioni**:

- Isolare i livelli è stato d'ascolto della pagina sui punti di somma che il grafo ha già, scartato un livello per Altoparlante che obbliga a impostare la patch per filoni ([ARCHITECTURE.md](ARCHITECTURE.md) #Audio nel browser).
- Le funzioni accese e spente stanno sull'account, con elenco e default nella pagina; scartato il localStorage, che resta per le scelte di vista ([ARCHITECTURE.md](ARCHITECTURE.md) #Audio nel browser).
- Il brano è un documento a parte con una copia della patch per traccia e il render in background; scartati i momenti creabili dall'MCP come base dell'arrangiamento e il render sincrono. Il mix sta nel backend finché la pagina non suona i brani ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).

**Prossimo passo**: M8b, timeline e piano roll sullo stesso documento, partendo dalla misura di quante tracce regge il worklet con un motore per traccia e da un caso condiviso per la conversione da battiti a secondi, che oggi esiste solo in Python. Restano da fare a mano le prove di M5 in produzione e di M4 con Claude Code, il distacco dei cavi con mouse e trackpad e una tastiera MIDI vera.

## Ciclo 8: un salvaschermo che segue la musica, e le lacune dell'MCP per chi produce

**Obiettivo**: dopo M6, dare alla vista immersiva un salvaschermo guidato dalla musica che suona, e raccogliere quello che manca all'MCP quando un agente deve consegnare un brano.

**Fatto**:

- Concept `docs/concepts/concept-c-salvaschermo.html`: tre scene alimentate dall'audio vero (cristallo, costellazione della patch, campo di particelle), poi quattro astratte (creste, Lissajous, flusso, plexus) dopo che le prime non avevano convinto del tutto. Scelte tutte tranne la costellazione.
- Motore: l'analisi della sua uscita (`engine/src/analysis.h`), ogni 1024 campioni e solo mentre serve: livello, 32 bande, attacchi, brillantezza, armonia sul circolo delle quinte dai picchi interpolati, spettro fine e ultimi campioni dei due lati. L'Arcobaleno e l'analisi usano la stessa FFT (`engine/src/fft.h`).
- Pagina: il salvaschermo della vista immersiva, spento di default e acceso da Visualizza, parte dopo un minuto senza puntatore se l'audio suona e mostra sei scene WebGL2 a rotazione; il puntatore o Esc lo chiudono, le note no, e lo schermo resta acceso. E2E in `frontend/e2e/screensaver.spec.ts`.
- Correzioni: il Fiume somma le voci che riceve come l'Altoparlante (una Tastiera polifonica su un canale faceva girare quattro copie del mixer e degli effetti dopo, e suonava quattro volte più forte), `check_patch` non segnala più Oblò e Arcobaleno come fuori dal percorso del suono, due test che su CI non aspettavano abbastanza (sessione dal vivo con due pagine, salvataggio di un momento).
- Una prova del 2026-11-24, un agente che fa via MCP la musica di un teaser video, ha messo in fila quello che manca per consegnare un brano: render con l'audio, prove che non toccano la patch dal vivo, arrangiamento, automazione, due bug ([BACKLOG.md](BACKLOG.md) #MCP per agenti che producono musica).

**Decisioni**:

- La musica per il salvaschermo la misura il motore, scartata un'analisi in JavaScript con un AnalyserNode; scartata la scena della costellazione della patch ([ARCHITECTURE.md](ARCHITECTURE.md) #Audio nel browser).
- Un modulo può dichiararsi punto di mix (`piezo_mixes_voices`): somma le voci e gira una volta sola, come l'Altoparlante ([CONVENTIONS.md](CONVENTIONS.md) #Motore).

**Prossimo passo**: M7 (ciclo creativo con l'LLM), con davanti le lacune dell'MCP emerse dalla prova del teaser. Restano da fare a mano le prove di M5 in produzione e di M4 con Claude Code, il distacco dei cavi con mouse e trackpad e una tastiera MIDI vera.

## Ciclo 7: rack completo (M6), moduli generativi e l'intro di un video

**Obiettivo**: dare a piezo i mezzi per patch generative grandi come quelle di Bitwig Grid: modulazione di ogni parametro, polifonia, stereo, una trentina di tipi nuovi, strumenti per guardare il segnale e un canvas che regge 250 moduli.

**Fatto**:

- Prima di M6, sette moduli per far cambiare una patch nel tempo: Leva (attenuverter con offset, prima della famiglia modulazione), Marea (LFO da 0,01 a 20 Hz, dalla sinusoide a un passo casuale con seme), Ingranaggio (divisore di clock), ingressi CV per la forma del Cristallo e la risonanza del Prisma, e per l'ambient generativo Grotta (riverbero) e Valle (delay a nastro) in una nuova famiglia spazio, Pentagramma (quantizzatore su dieci scale) e Moneta (gate a probabilità). Un parametro può essere una scelta con nome, dal `style:menu` di Faust.
- Patch v3: un cavo può finire su un parametro, con la profondità sul cavo (`amount`, operazione `set_amount`), sommata alla manopola una volta per blocco da 32 campioni; i cavi portano fino a 16 voci, decise dal parametro `voices` della Tastiera, con una copia di ogni modulo per voce e la somma nell'Altoparlante. Le patch senza l'una e l'altra suonano bit per bit come prima; migrazioni v2→v3 in TypeScript, Python e Alembic.
- Motore: `piezo_normals` per gli ingressi scollegati (il destro legge il sinistro), un seme per voce, e un test che suona ogni tipo del catalogo al default e agli estremi. I pannelli seguono l'ordine dichiarato dei parametri, non quello alfabetico di Faust.
- Trenta tipi nuovi, ognuno con la sua scheda Studio: spazio e dinamica (Nebbia, Stormo, Onda, Miraggio, Ventaglio, Bilico, Fiume, Diga), timbro (Lente, Brace, Origami, Fornace, Canna, Mosaico, con ADAA sui non lineari), suono (Vento, Corda, Campana, Orbita, Tamburo), modulazione (Scatto, Miele, Abaco, Altalena, Soglia, Bivio, Arco), ritmo e caso (Telaio e Memoria in C++, Grandine, Clessidra). Nella pagina le scelte a due valori sono manopole con nome, e la guida delle famiglie li elenca.
- Oblò (oscilloscopio a due tracce con il picco) e Arcobaleno (spettro a 128 bande): l'immagine la calcola il motore, il worklet la copia in un SharedArrayBuffer e la pagina la disegna a ogni frame.
- Cornici con nome in `layout.frames` (operazioni `set_frame` e `remove_frame`, in TypeScript e in Python con i casi condivisi): trascinata dal titolo, una cornice porta con sé i moduli che hanno l'angolo dentro, in un solo passo di annulla. Canvas misurato a 253 moduli e 300 cavi con l'audio acceso: 60 fps, senza virtualizzare i nodi.
- Demo "Nebbia di vetro": Telaio e Memoria in un quantizzatore e una corda, un pad a quattro voci, diffusore, chorus e riverbero in un compressore, ordinati in quattro cornici.
- Un esperimento: l'intro di un video con il pad suonato da piezo, poi una seconda direzione tutta in vetro, a confronto in `ab.html`.
- Correzioni: il catalogo stampa i numeri come il float più corto che torna uguale (il minimo di un attacco non è più fuori dal suo stesso intervallo), il binding JS rinnova le viste sulle uscite quando il motore viene ricreato (un secondo render sullo stesso motore leggeva memoria liberata), la profondità trascinata sul canvas arriva al worklet, `make clap` esporta dalla radice del repository.

**Decisioni**:

- Modulazione di ogni parametro con la profondità sul cavo, a blocchi da 32 campioni; scartati gli ingressi CV dichiarati a mano su ogni modulo e l'attenuatore obbligatorio ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Polifonia sui cavi con una copia del modulo per voce, scartata la duplicazione esplicita del grafo ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Le cornici ricavano i moduli che contengono dalla posizione, scartati i sotto-grafi di React Flow ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Oscilloscopio e spettro calcolati nel motore, niente analisi in JavaScript; ADAA contro l'aliasing, con l'oversampling nel [BACKLOG](BACKLOG.md) ([ARCHITECTURE.md](ARCHITECTURE.md) #Audio nel browser).

**Prossimo passo**: M7 (ciclo creativo con l'LLM). Restano da fare a mano la prova di M5 in produzione, quella di M4 con Claude Code, il distacco dei cavi con mouse e trackpad e una tastiera MIDI vera.

## Ciclo 6: momenti, render e CLAP (M5), documenti e ritocchi alla pagina

**Obiettivo**: dare a piezo una libreria di momenti ascoltati e giudicati, renderizzati fuori dal browser con lo stesso motore e misurati, cercabili per descrizione; prima, fare della patch dal vivo un documento da aprire e salvare e sistemare menu, barra e Studio.

**Fatto**:

- Documenti: la patch dal vivo apre un documento di "Le mie patch" con il segno delle modifiche non salvate, "Salva" lo sovrascrive e "Salva come" ne crea un figlio; aprire un documento o una demo è una modifica che si annulla. Le demo passano in `patches/demos/`, lette da pagina e backend; una patch senza nome aperta da una demo o da un momento ne porta il titolo. Le modifiche hanno una nota, la pagina dice al server audio e note premute, il backend calcola l'ingombro dei moduli come la pagina. Nuovi tool MCP: `get_session`, `check_patch`, `list_patches`, `open_patch`, `save_patch`, `arrange`.
- Pagina: menu principale con la patch aperta (si ascolta dalla sua scheda), "Le mie patch" (rinomina, duplica, elimina) e le demo; barra dei menu classica (File, Modifica, Visualizza, Connessioni, Aiuto) con le scorciatoie; vista immersiva con soli dispositivi e cavi. Barra in alto su una riga con il pannello Audio (latenza, frequenza, MIDI, livelli, con i misuratori che ora si muovono), niente piè di pagina; il punto dell'audio è ambra finché non c'è una tastiera MIDI collegata. Dati REST con TanStack Query; sessione dal vivo divisa in socket e richieste laterali.
- Studio: una guida navigabile con otto pagine generali in `engine/modules/docs/guide/`, indice con i moduli per famiglia, ricerca, link interni con avanti e indietro, pannello ridimensionabile; `get_study_page` serve anche guida e indice.
- Cavi: un cavo si stacca prendendone lo spinotto sull'ingresso, segue il puntatore con la stessa fune e si sposta su un altro ingresso in un solo passo di annulla; un'uscita con dei cavi torna a far partire cavi nuovi.
- Momenti: `renderMoment` e `render_moment` trasformano patch e note in campioni allo stesso modo, verificati da un caso d'identità con una raffica che riempie la coda del motore. Il backend salva il momento solo dalla pagina e lo renderizza nella stessa transazione con `engine.wasm` via wasmtime, in un thread uno alla volta: un render per versione del motore, FLAC a 16 bit in `render_audio`, feature misurate in numpy (livello, brillantezza, ruvidità, attacco, registro, tonalità e modo, tempo), giudizi con valenza, attivazione, parole e nota sul render ascoltato. Nella pagina "Registra" (o "Cattura" senza Tastiera), "I miei momenti", la pagina del momento con ascolto del render a motore abbassato, misure in parole, "Rifai il render", piano del giudizio e "Apri la patch di questo momento".
- MCP: `render_patch` (render della patch dal vivo con le note scelte dal modello, senza salvare), `list_moments`, `get_moment`, `search_moments`, e `intent` su `render_patch` per la similarità con una descrizione.
- CLAP: `laion/clap-htsat-unfused` in ONNX su onnxruntime, esportato da uno script che verifica il checkpoint e confronta con torch (coseno 1 - 1e-7). Ogni render porta il suo embedding (pgvector, 512 dimensioni, col modello che l'ha fatto), `embed-missing` completa quelli mancanti; ricerca dei momenti per descrizione e per somiglianza nell'API della pagina, che non la usa ancora. In produzione uno stage del Dockerfile esporta il modello e il backend passa a 2 GB (circa 830 MB a riposo, 930 di picco).

**Decisioni**:

- La patch dal vivo modifica un documento, scartate le istantanee immutabili a ogni salvataggio ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Il momento è un'istantanea della patch con il render conservato in Postgres, uno per versione del motore; scartati il riferimento al documento, i file su volume, l'object storage, il render rifatto al bisogno e `librosa` per le feature ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- CLAP `clap-htsat-unfused` in ONNX, scelto misurando su dieci suoni; scartati `larger_clap_general` e `larger_clap_music`, torch in produzione, la quantizzazione e il modello su volume ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).

**Prossimo passo**: la prova a mano di M5 in produzione ([features/moments.md](features/moments.md) #Prova a mano), insieme a quella di M4 con Claude Code; poi M7 (ciclo creativo con l'LLM).

## Ciclo 5: online su terra, MCP con OAuth (M4) e sistema di colori

**Obiettivo**: mettere piezo online e aprire la patch dal vivo ai client MCP, protetti da OAuth 2.1; poi dare al canvas un'identità visiva in cui ogni colore abbia un solo significato.

**Fatto**:

- Online su `terra` all'indirizzo https://synth.esse.dev: il proxy di piezo dietro il Caddy condiviso del server, sulla rete Docker `web`, con il client preso da `CF-Connecting-IP`. GitHub Actions a ogni push su `main`: `make check`, immagini su GHCR, deploy `recreate` con `deploy.sh`. Segreti cifrati con sops in `.env.prod.enc`, backup notturno del database dichiarato in `deploy/backup.env`. Postgres 18 con pgvector, anche in sviluppo, come in produzione. Make passa ogni ricetta da bash, per il `PATH` di emsdk sul runner.
- Server di autorizzazione OAuth 2.1 nel backend (`backend/app/oauth/`): metadati RFC 8414 e RFC 9728, PKCE, Client ID Metadata Document con scaricamento blindato (IP pubblici, connessione all'IP già controllato, limiti di dimensione e tempo, cache), registrazione dinamica disattivabile, refresh token che ruotano con rilevamento del riuso, revoca, token legati alla risorsa e `iss` in ogni risposta. Schermata di consenso e pannello dei client collegati nella pagina; tabelle `oauth_*` nella quarta migrazione.
- Server MCP su `/mcp` (`backend/app/mcp/`), senza stato, sulla specifica 2026-07-28: argomenti stretti, catalogo, patch, schede Studio, cronologia, operazioni con chiave di idempotenza, `add_module`, annulla e ripeti, nota di prova suonata dalla pagina. Le scritture passano dalla sessione dal vivo: la pagina le mostra e le suona subito, con un avviso che nomina il client e Annulla. Provato in pytest con il client dell'SDK nei due protocolli e in Playwright con un client scritto apposta, dal consenso a un modulo aggiunto.
- Logo: il wordmark con la gamba della p come cavo che finisce nello spinotto (variante F1 di `docs/concepts/concept-a-logo.html`), e la favicon con la sola p.
- Cavi a nastro a due fili in un solo colore pieno, con uno spinotto mini dello stesso colore e impulsi più chiari mentre l'audio suona (variante C1b di `docs/concepts/concept-a-cavi.html`).
- Colore per tipo di segnale (variante D di `docs/concepts/concept-b-colori.html`): ogni presa dichiara nel catalogo del motore il segnale che porta (audio, controllo, gate), esposto a pagina, backend e MCP; il cavo prende il colore della sua uscita. Patch schema v2: spariscono `layout.cables`, il colore di `connect` e `set_cable_color`, con le migrazioni v1→v2 in TypeScript e in Python sui casi condivisi di `contracts/migrations/` e una migrazione Alembic che riscrive patch dal vivo, patch salvate e cronologia. Pannelli grafite con la famiglia nel colore del nome, legenda dei segnali come striscia sulla minimappa, il tipo del modulo come link alla sua scheda Studio al posto del bottone tondo.

**Decisioni**:

- In produzione dietro il Caddy condiviso di terra, con header e route nel proxy di piezo; scartate le route di piezo nel Caddyfile di terra ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).
- Server di autorizzazione scritto su FastAPI, scartato il kit dell'SDK MCP che non copre metadata document, `iss` negli errori e `scope` nel 401; argomenti dei tool stretti e `add_module` come sola scorciatoia sopra le operazioni ([features/mcp.md](features/mcp.md)).
- Il colore sul canvas dice il segnale e si ricava dal catalogo, non è più una scelta dell'utente né un dato della patch; scartati i colori a indice, il colore della famiglia della sorgente, la tinta fredda unica e i pannelli chiari ([ARCHITECTURE.md](ARCHITECTURE.md) #Decisioni chiave).

**Prossimo passo**: la prova a mano di M4 con Claude Code vero su https://synth.esse.dev/mcp, poi M5 (libreria e render). La tastiera MIDI vera resta da provare a mano.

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
