# Bivio
porte logiche

A un bivio due strade si incontrano e si separano. Il Bivio fa incontrare due gate e ne ricava quattro: quando sono aperti tutti e due, quando almeno uno, quando uno solo, e il contrario del primo. Con due ritmi semplici se ne costruisce uno nuovo.

## Come funziona

Guarda i gate che arrivano in A e in B, istante per istante, e apre ciascuna uscita secondo una regola. Queste regole vengono dall'elettronica digitale e hanno nomi inglesi, che sono anche quelli delle prese:

- AND ("e"): aperto quando A e B sono aperti insieme.
- OR ("o"): aperto quando è aperto almeno uno dei due.
- XOR ("o l'uno o l'altro"): aperto quando ne è aperto uno solo, chiuso quando sono aperti o chiusi tutti e due.
- Non A: aperto quando A è chiuso, e il contrario.

Un ingresso senza cavo è sempre chiuso. Il Bivio non ha manopole: fa solo i conti.

## Prese

- **A** (ingresso): il primo gate, per esempio da un [Pendolo](clock).
- **B** (ingresso): il secondo gate, per esempio da un [Ingranaggio](divider) o una [Moneta](coin).
- **AND**: aperto quando A e B sono aperti insieme.
- **OR**: aperto quando almeno uno dei due è aperto.
- **XOR**: aperto quando uno solo dei due è aperto.
- **Non A**: aperto quando A è chiuso.

## Da provare

- Un Pendolo in due Ingranaggi, uno con Rapporto 3 in A e uno con Rapporto 4 in B, l'OR a un [Respiro](env): un ritmo zoppo che si ripete ogni dodici battiti. Lo XOR dà lo stesso ritmo senza il colpo in cui i due coincidono, l'AND solo quel colpo.
- Due Monete sullo stesso Pendolo, con semi diversi, in A e B: l'AND suona di rado, l'OR spesso, lo XOR fra i due. Tre densità dallo stesso caso, per tre voci.
- Il gate di un [Carillon](sequencer) in A e Non A al Clock di un [Dado](random): il Dado cambia valore solo nelle pause fra le note, e il timbro della nota dopo è già pronto.
