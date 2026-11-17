# Leva
scala e spostamento

Con una leva sposti un peso grande con poca forza, o uno piccolo con tanta, e se la spingi da una parte l'altra si alza. La Leva fa lo stesso con i segnali di controllo: li allarga o li stringe, li capovolge e li sposta più su o più giù.

## Come funziona

Prende il segnale che entra, lo moltiplica per la Quantità e gli aggiunge lo Spostamento. Con la Quantità a 1 e lo Spostamento a zero lo lascia com'è; a 0,5 ne dimezza l'escursione; con valori negativi lo capovolge, così un inviluppo che sale diventa uno che scende. Senza niente nell'ingresso resta solo lo Spostamento: una tensione ferma, utile per accordare o trasporre. In gergo è un attenuverter con offset.

## Controlli

- **Quantità**: per quanto moltiplica il segnale, da -2 a 2. Sotto 1 lo stringe, sopra lo allarga, sotto zero lo capovolge.
- **Spostamento**: quanto aggiunge, in semitoni come l'Intonazione del Cristallo. Dodici semitoni sono un'unità di controllo, cioè un'ottava di altezza.

## Prese

- **Ingresso**: il segnale di controllo da dosare, per esempio un [Respiro](env) o un [Dado](random).
- **Uscita**: il segnale dosato e spostato, da mandare all'Altezza del [Cristallo](osc) o al CV taglio del [Prisma](ladder).

## Da provare

- Un kick: un Respiro con Decadimento cortissimo nell'Ingresso, Quantità a 2, l'Uscita all'Altezza di un Cristallo con l'Intonazione al minimo. A ogni battito la nota parte due ottave sopra e crolla.
- Nessun cavo nell'Ingresso, Spostamento a -12: il Cristallo a cui la mandi scende di un'ottava, sotto il limite della sua Intonazione.
- Quantità a -1 fra un Respiro e il Prisma: il filtro si chiude sull'attacco e si riapre dopo.
