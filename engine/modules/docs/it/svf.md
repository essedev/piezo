# Lente
filtro multimodo

Una lente mette a fuoco una parte dell'immagine e sfuma il resto. La Lente fa lo stesso con il suono: sceglie una zona di frequenze e la mette in primo piano, in quattro modi diversi e tutti insieme, uno per uscita.

## Come funziona

Un suono è fatto di tante frequenze, dalla fondamentale agli armonici acuti. La Lente le divide attorno al taglio e offre quattro letture dello stesso suono: il Passa-basso tiene quello che sta sotto il taglio, il Passa-alto quello che sta sopra, il Passa-banda solo una fascia attorno al taglio, il Notch tutto tranne quella fascia. Oltre il taglio il suono cala di 12 dB per ottava: un'ottava sopra il taglio arriva a circa un quarto del volume, due ottave sopra a un sedicesimo. È più dolce del [Prisma](ladder), che ne toglie il doppio, e resta pulita: non distorce nemmeno quando la spingi. In gergo è un "state variable filter", un filtro a variabili di stato, nella versione digitale di Andrew Simper, stabile a qualunque taglio.

## Controlli

- **Taglio**: la frequenza attorno a cui la Lente divide il suono, in hertz.
- **Risonanza**: quanto la Lente enfatizza le frequenze vicine al taglio. A zero non c'è nessun picco; verso il massimo il filtro fischia e un suono che cade proprio sul taglio esce molto più forte: abbassa il volume prima di salire. Nel Notch, invece, alzarla stringe il buco.
- **Quantità modulazione**: di quante ottave il segnale sulla presa CV taglio sposta il taglio. Parte da zero, e a zero il segnale non fa niente; negativa, sposta il taglio al contrario.

## Prese

- **Ingresso**: il suono da filtrare.
- **CV taglio** (ingresso): un segnale che muove il taglio, in ottave, per esempio il [Respiro](env) o la [Marea](lfo).
- **Passa-basso**: il suono senza gli acuti sopra il taglio, più scuro.
- **Passa-banda**: solo la fascia attorno al taglio, sottile e nasale.
- **Passa-alto**: il suono senza i bassi sotto il taglio, più leggero.
- **Notch**: il suono intero meno la fascia attorno al taglio, come se qualcuno ci avesse fatto un buco.

## Da provare

- Un [Cristallo](osc) nella Lente, il Passa-banda all'[Altoparlante](output) e una [Marea](lfo) lenta nel CV taglio con Quantità modulazione a 2: la fascia scorre su e giù e il suono sembra parlare.
- Passa-basso a sinistra e Passa-alto a destra dell'Altoparlante: lo stesso suono si apre in due, il corpo da una parte e il brillio dall'altra.
- Risonanza a zero, dove il buco è più largo, e il Notch all'Altoparlante: con un [Respiro](env) nel CV taglio e Quantità modulazione a 3 il buco corre attraverso il suono a ogni nota, come un phaser.
