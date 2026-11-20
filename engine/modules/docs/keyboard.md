# Tastiera
note dal vivo

La Tastiera porta nella patch quello che suoni tu, dalla tastiera del computer o da una tastiera MIDI.

## Come funziona

Quando premi un tasto manda la nota sull'uscita Altezza e apre il Gate finché lo tieni premuto. Con una voce suona una nota alla volta: se ne premi un'altra mentre tieni la prima vince l'ultima, e lasciandola torni a quella di prima. La Velocità dice quanto forte hai premuto, se la tastiera MIDI lo sa misurare.

Con più voci ogni nota ne prende una sua, e i cavi che partono dalla Tastiera portano tutte le voci insieme: ogni modulo che le riceve suona una copia di sé per voce, e l'Altoparlante le somma. Così un accordo esce da un solo oscillatore, un solo filtro e un solo inviluppo sul canvas. Una nota nuova prende la voce libera che ha suonato meno di recente, così le code dei rilasci finiscono di suonare; se sono tutte occupate ruba quella partita per prima.

## Controlli

- **Voci**: quante note insieme, da 1 a 16. Ogni voce in più costa al motore una copia di ogni modulo che la riceve: con patch grandi conviene tenerne poche. Cambiarle ricomincia le voci da zero.

## Prese

- **Altezza**: la nota premuta, come tensione (0 è il Do centrale, un'unità è un'ottava), una per voce.
- **Gate**: aperto finché tieni premuto, uno per voce.
- **Velocità**: quanto forte hai premuto, da 0 a 1, una per voce.

## Da provare

- Porta le Voci a 4, collega Altezza a un [Cristallo](osc) e Gate a un [Respiro](env), e suona un accordo.
- Sulla tastiera del computer A è il Do, la fila sotto i tasti bianchi, quella sopra i neri; Z e X cambiano ottava. Il resto è in [Suonare](suonare).
