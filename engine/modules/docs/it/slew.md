# Miele
rallentatore

Un cucchiaio che attraversa il miele non può andare a scatti: per quanto spingi, scivola. Il Miele fa lo stesso con i segnali di controllo: un salto improvviso diventa una scivolata, con un tempo per salire e uno per scendere.

## Come funziona

Il segnale che entra cerca di arrivare subito al nuovo valore; il Miele lo lascia andare solo alla velocità che gli dai. Quando il segnale sale conta la Salita, quando scende la Discesa, così puoi avere una salita lenta e una discesa svelta, o il contrario. Su una melodia è il portamento: le note non saltano, scivolano l'una nell'altra. In gergo si chiama "slew limiter" o "lag".

Con la Forma lineare si muove a velocità costante: un salto di un'unità (un'ottava di altezza, o un inviluppo da 0 a 1) dura il tempo impostato, un salto di due unità dura il doppio. Con la Forma esponenziale parte svelto e rallenta arrivando, come una corda che si assesta: qualunque salto, grande o piccolo, è quasi compiuto (al 99%) nel tempo impostato.

## Controlli

- **Salita**: quanto ci mette a salire, in secondi, da un millesimo a dieci.
- **Discesa**: quanto ci mette a scendere, in secondi, da un millesimo a dieci.
- **Forma**: lineare, a velocità costante; esponenziale, svelto all'inizio e lento alla fine, con lo stesso tempo per ogni salto.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei.

## Prese

- **Ingresso**: il segnale da rallentare, per esempio l'Altezza di una [Tastiera](keyboard), un [Dado](random) o un [Carillon](sequencer).
- **Uscita**: lo stesso segnale, senza scatti.

## Da provare

- Fra l'Altezza del Carillon e il [Cristallo](osc), Salita e Discesa a 0,08 secondi con Forma esponenziale: la melodia scivola da una nota all'altra come una voce o un violino.
- Un Dado che lancia a ogni battito di un [Pendolo](clock), nel Miele con Salita e Discesa lunghe, poi al CV taglio di un [Prisma](ladder): invece di gradini casuali, un filtro che vaga piano senza mai ripetersi.
- Il gate di un Carillon nell'Ingresso, Salita a 0,3 e Discesa a 0,01, l'Uscita alla Valvola: un gate diventa un inviluppo semplice che entra dolce e si chiude di colpo. Inverti i due tempi per un suono che attacca secco e sfuma.
