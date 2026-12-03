# Scene

Stato: in corso in M9 (S3 scene della patch, S4 scene nei brani, vedi [ROADMAP](../ROADMAP.md)). Fatti: scene e `tempo` nella patch v4, operazioni in TypeScript e Python con i casi condivisi, MCP. Da fare: lo scivolamento nel worklet, la barra delle scene, le scene nei brani. Viene da una discussione del 20 novembre 2026 rimasta senza documento, ripresa nel [concept](../concepts/concept-d-musica.html) #Scene della patch.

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

- **Parametri continui**: scivolano dal valore che hanno al valore della scena in `morph_s` secondi, in linea retta nella corsa della manopola, a gradini ogni 10 ms che il motore ammorbidisce, come le curve dei brani ([songs](songs.md) #Dai battiti al motore). Lo fa il worklet, blocco per blocco, con la funzione condivisa che genera i gradini (`glideSteps` in TypeScript, `glide_steps` in Python, casi in `contracts/glide/`): nessun DSP in JavaScript, solo eventi di parametro. Un parametro a passi interi scivola a passi.
- **Parametri a scatti**: quelli con una scelta con nome (`options` nel catalogo: la scala del Pentagramma, la forma di un oscillatore) non scivolano: cambiano sul primo battito della battuta successiva. Il worklet conta i battiti del Pendolo del `tempo` (i fronti di salita della sua uscita, divisi per la suddivisione) da quando il modulo è nato nel motore: il primo battito di ogni gruppo di `beats_per_bar` è l'inizio di una battuta. Senza Pendolo, cambiano alla fine dello scivolamento.
- **Annullare** un richiamo torna ai valori di prima subito, senza scivolare.
- Un richiamo mentre ne scivola un altro riparte dai valori che i parametri hanno in quell'istante.
- Il motore dal vivo non ha bisogno di saperlo: riceve cambi di parametro come da una manopola. La patch confermata ha già i valori di arrivo; la pagina riceve `recall_scene` nella `change` (o lo applica lei stessa) e chiede al worklet lo scivolamento.

## Pagina

La barra delle scene, una funzione spegnibile in `FEATURES` ("Scene"): sopra il canvas, un bottone per scena con il nome, "Salva scena", il tempo di scivolamento (0, 1, 2, 4, 8 s o battute se c'è un `tempo`). Clic su una scena la richiama; il menu della scena la rinomina, la riscrive con i valori attuali o la toglie. La scena richiamata per ultima resta accesa finché un suo parametro non cambia.

## Brani (S4)

Una traccia ha `scenes`, eventi `{beat, scene, morph_beats}` in ordine di battito, al posto delle curve scritte a mano per ogni manopola. Nel render (`backend/app/songs/timeline.py`) un evento diventa cambi di parametro: lo scivolamento in gradini ogni 10 ms lungo `morph_beats` battiti, i parametri a scatti sul primo battito della battuta successiva della griglia del brano (o sul battito dell'evento se cade già su una battuta). Una curva e una scena sullo stesso parametro: vince l'evento che arriva dopo nel tempo. Un cue di Motio diventa un cambio di scena ([concept](../concepts/concept-d-musica.html) #Il ponte con Motio).

## MCP

- `get_patch` riporta scene e `tempo`; le istruzioni del server spiegano che una scena è il modo di cambiare carattere a una patch nel tempo, e che in un brano si scrive come evento.
- `apply_operations` accetta `set_scene`, `remove_scene`, `recall_scene`, `set_tempo`. Un richiamo da un client MCP scivola nella pagina come uno dalla pagina.
- `set_track` accetta `scenes` sulle tracce dei brani.

## Test

- `contracts/operations/`: le operazioni sulle scene, il richiamo e il suo inverso, i valori tolti con un modulo.
- `contracts/glide/`: i gradini dello scivolamento (rette, passi interi, durata zero, scala logaritmica), in Vitest e in pytest.
- Worklet (Vitest con il motore vero): lo scivolamento arriva al valore in `morph_s`, i parametri a scatti cambiano sul battito giusto di un Pendolo.
- Backend: un brano con eventi scena renderizzato uguale allo stesso brano con le curve equivalenti scritte a mano.
- E2E: salvare due scene, richiamarle con scivolamento, annullare.
