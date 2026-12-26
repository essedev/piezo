# Crocevia
smistatore di note

Un incrocio con un vigile: ogni nota prende la sua strada. Il Crocevia lascia passare solo le note di un intervallo, così una sola Tastiera suona voci diverse, ciascuna sulle sue note: una batteria intera su una traccia, un basso sotto e un accordo sopra.

## Come funziona

Si mette fra una [Tastiera](keyboard) e una voce: Altezza, Gate e Velocità della Tastiera entrano, e escono uguali solo per le note fra Da nota e A nota. Per le altre il Gate resta chiuso e la Velocità a zero, quindi la voce dietro non suona. Con più Crocevia sulla stessa Tastiera, ognuno con il suo intervallo, ogni nota arriva alla sua voce.

Con una Tastiera a più voci, ogni voce del cavo passa o no per conto suo: un colpo di cassa e uno di rullante insieme arrivano ciascuno alla sua voce. Con una Tastiera a una voce, una nota fuori dall'intervallo chiude il Gate anche a quella che stava suonando: per un kit di batteria conviene dare alla Tastiera qualche voce.

## Controlli

- **Da nota** e **A nota**: l'intervallo di note che passa, in numeri di nota MIDI (60 è il Do centrale, 36 il Do due ottave sotto). Uguali, passa una nota sola: un tamburo per tasto.
- **Accordatura**: "come arriva" lascia l'altezza della nota; "dalla prima nota" la sposta perché Da nota suoni come il Do centrale, così ogni tamburo è accordato a partire dalla sua nota.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei.

## Prese

- **Altezza**, **Gate**, **Velocità** in ingresso: dalla Tastiera.
- **Altezza**, **Gate**, **Velocità** in uscita: verso la voce, per esempio un [Tamburo](drum) o una sub-patch con le sue prese.

## Da provare

- Tre Crocevia sulla stessa Tastiera a 4 voci, Da nota e A nota a 36, 38 e 42, verso tre [Tamburi](drum) diversi: cassa, rullante e charleston, suonati da un brano su una traccia sola.
- Un Crocevia da 0 a 59 verso un basso e uno da 60 a 127 verso un pad: la metà sinistra della tastiera suona il basso, la destra il pad.
- Accordatura "dalla prima nota" e un intervallo di un'ottava verso un [Tamburo](drum): dodici tasti, lo stesso tamburo accordato dodici volte.
