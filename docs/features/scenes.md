# Scene

Stato: fatto in M9 (S3 scene della patch, S4 scene nei brani, storia in [CYCLES](../CYCLES.md) #Ciclo 11). Fatti: scene e `tempo` nella patch v4, operazioni in TypeScript e Python con i casi condivisi, MCP, scivolamento nel worklet, barra delle scene (S3); eventi scena nelle tracce dei brani, nel render del backend (S4). La pagina li suonerà con i brani (M8b). Viene da una discussione del 20 novembre 2026 rimasta senza documento, ripresa nel [concept](../concepts/concept-d-musica.html) #Scene della patch.

Patch diverse servono per mondi sonori diversi; dentro lo stesso mondo si usa una patch sola con delle scene. Una scena è un insieme di valori di manopole con un nome; richiamarla fa scivolare le manopole nel tempo scelto, mentre quelle a scatti, come la scala, cambiano alla battuta successiva. Con le sub-patch le scene restano piccole: tengono i valori delle manopole esposte, non quelli di ogni modulo interno.

## Il documento (patch v4)

- `scenes` (assente quando non ce ne sono) mappa un id (minuscole ASCII) a una scena: `name` (al più 60 caratteri) e `values`, che mappa `"<modulo>.<parametro>"` a un valore. I moduli sono quelli della patch, istanze di sub-patch comprese (il parametro è allora una manopola esposta); mai i moduli dentro una definizione.
- `tempo` facoltativo: `{clock, beats_per_bar}`, il Pendolo che dà la battuta (un modulo `clock` della patch, o un id srotolato dentro una sub-patch, `struttura-1/pendolo-1`) e quante battute ha la misura (4 se manca). Senza, la pagina usa il primo Pendolo per id srotolato.
- Al più 32 scene per patch e 256 valori per scena. Ogni valore sta nell'intervallo del suo parametro.

## Operazioni

- `set_scene {id, scene}` crea o sostituisce una scena, `remove_scene {id}` la toglie, come le cornici.
- `recall_scene {id, morph_s}`: porta ogni parametro della scena al suo valore, come un gruppo di `set_param`; l'inverso rimette i valori di prima, senza scivolamento. `morph_s` (da 0 a 60, 0 se manca) non cambia la patch: dice a chi suona come arrivarci. La patch dopo il richiamo è la stessa con qualunque `morph_s`, quindi annulla, cronologia e salvataggi non dipendono dal tempo.
- `set_tempo {tempo}` imposta il riferimento della battuta; senza `tempo` lo toglie (un campo assente, mai `null`, come `set_label` con `""`).
- Dopo ogni operazione le scene tengono solo valori di manopole che la patch ha ancora, e `tempo` solo un Pendolo che c'è ancora: togliere un modulo toglie i suoi valori e, se era il Pendolo, il tempo, nella stessa operazione; l'inverso li rimette dopo il modulo.
- "Salva la scena" nella pagina è un `set_scene` con i valori attuali dei parametri scelti (di default, tutte le manopole esposte e i parametri dei moduli fuori dalle sub-patch che differiscono dal default).

## Come suona un richiamo

- **Parametri continui**: scivolano dal valore che hanno al valore della scena in `morph_s` secondi, in linea retta nella corsa della manopola, a gradini ogni 10 ms che il motore ammorbidisce, come le curve dei brani ([songs](songs.md) #Dai battiti al motore). Lo fa il worklet, blocco per blocco (`frontend/src/audio/knob-motion.ts`), con la funzione condivisa che genera i gradini (`glideSteps` in `engine/bindings/js/glide.ts`, `glide_steps` in `backend/app/patch/glide.py`, casi in `contracts/glide/`): nessun DSP in JavaScript, solo eventi di parametro, e i gradini si calcolano all'arrivo del messaggio, mai mentre il motore suona. Un parametro a passi interi scivola a passi. Lo scivolamento vale sui parametri della patch srotolata: una manopola esposta scivola nei parametri che muove.
- **Parametri a scatti**: quelli con una scelta con nome (`options` nel catalogo: la scala del Pentagramma, la forma di un oscillatore) non scivolano: cambiano sul primo battito della battuta successiva. Il worklet conta i battiti del Pendolo del `tempo` (i fronti di salita della sua uscita, divisi per la suddivisione) da quando il modulo è nato nel motore: il primo battito di ogni gruppo di `beats_per_bar` è l'inizio di una battuta. Senza Pendolo, cambiano alla fine dello scivolamento.
- **Annullare** un richiamo torna ai valori di prima subito, senza scivolare.
- Un richiamo mentre ne scivola un altro riparte dai valori che i parametri hanno in quell'istante.
- Il motore dal vivo non ha bisogno di saperlo: riceve cambi di parametro come da una manopola. La patch confermata ha già i valori di arrivo; la sessione dal vivo della pagina segna `glide` quando applica un `recall_scene` con `morph_s` (suo o di un altro client: la conferma del proprio non lo ripete), e `AudioEngine.sync` manda al worklet lo scivolamento al posto dei cambi immediati. Il Pendolo del `tempo` arriva al worklet a ogni cambio di struttura o di battuta.

## Pagina

La barra delle scene, una funzione spegnibile in `FEATURES` ("Scene"), in basso al centro del canvas della patch, fra i controlli dello zoom e la minimappa (non dentro una sub-patch né nella vista immersiva): un bottone per scena con il nome, "Salva scena", il tempo di scivolamento ("subito", 1, 2, 4 o 8 s) e "Battute da", il Pendolo del `tempo` fra quelli della patch e delle sue sub-patch. Clic su una scena la richiama; il tasto destro apre rinomina, "Riscrivi con le manopole di adesso" ed elimina. "Salva scena" tiene ogni manopola esposta delle sub-patch e ogni altra manopola lontana dal suo default, fuori le voci della Tastiera. È accesa la scena su cui stanno tutte le manopole che tiene: non c'è uno stato a parte, si ricava dalla patch (`frontend/src/features/scenes/`).

## Brani (S4)

Una traccia ha `scenes`, eventi `{beat, scene, morph_beats}` in ordine di battito (al più 256, `morph_beats` da 0 a 256, 0 se manca), al posto delle curve scritte a mano per ogni manopola; la scena deve esistere nella patch della traccia. Nel render (`backend/app/songs/timeline.py`) un evento diventa cambi di parametro sulla patch srotolata, come un richiamo nella pagina:

- i parametri continui scivolano con `glide_steps` dal valore che hanno in quell'istante al valore della scena in `morph_beats` battiti; una manopola esposta scivola nei parametri che muove;
- i parametri a scatti cambiano sul primo battito della battuta successiva della griglia del brano (`meter`), o sul battito dell'evento se apre già una battuta;
- ogni parametro è tenuto da quello che è partito per ultimo: un tratto di curva (da un battito con punti fino al successivo, o la tenuta dopo l'ultimo punto) o un evento scena (dal suo inizio, o dalla battuta per i parametri a scatti). Un evento che arriva mentre ne scivola un altro riparte dal valore raggiunto; un punto di curva dopo l'evento si riprende la manopola; sullo stesso istante vince la scena.

Senza eventi scena le curve restano cambi sulle manopole della patch, come prima: i brani già scritti suonano identici. Un cue di Motio diventa un cambio di scena ([concept](../concepts/concept-d-musica.html) #Il ponte con Motio).

## MCP

- `get_patch` riporta scene e `tempo`; le istruzioni del server spiegano che una scena è il modo di cambiare carattere a una patch nel tempo, e che in un brano si scrive come evento.
- `apply_operations` accetta `set_scene`, `remove_scene`, `recall_scene`, `set_tempo`. Un richiamo da un client MCP scivola nella pagina come uno dalla pagina.
- `set_track` accetta `scenes` sulle tracce dei brani.

## Test

- `contracts/operations/`: le operazioni sulle scene, il richiamo e il suo inverso, i valori tolti con un modulo.
- `contracts/glide/`: i gradini dello scivolamento (rette, passi interi, durata zero, scala logaritmica), in Vitest e in pytest.
- Worklet (Vitest con il motore vero): lo scivolamento arriva al valore in `morph_s`, i parametri a scatti cambiano sul battito giusto di un Pendolo.
- Backend (`backend/tests/test_song_scenes.py`): scivolamento, scelte sulla battuta, manopole esposte, richiamo durante uno scivolamento, curva contro scena, errori; un brano con eventi scena renderizzato identico allo stesso brano con le curve equivalenti scritte a mano; con Postgres e token veri un agente scrive gli eventi con `create_song` e `set_track` e renderizza.
- E2E: salvare due scene, richiamarle con scivolamento, annullare.
