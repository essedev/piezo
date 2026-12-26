# Marea
oscillatore lento

La marea sale e scende così piano che non la vedi muoversi, ma dopo un'ora la spiaggia è un'altra. La Marea fa lo stesso dentro la patch: un'onda troppo lenta per essere un suono, che sposta piano il filtro, il timbro o l'intonazione e fa cambiare il suono nel tempo.

## Come funziona

È un oscillatore come il Cristallo, ma lentissimo: invece di vibrare centinaia di volte al secondo compie un giro in qualche secondo, anche in più di un minuto. Non si ascolta, si collega: la sua Uscita è un segnale di controllo che va da -1 a 1, da mandare dove qualcosa deve muoversi da solo. In gergo è un LFO, low frequency oscillator.

La Forma sceglie il modo in cui sale e scende. Da sinistra a destra: sinusoide, morbida e regolare; triangolo, che sale e scende dritto; dente di sega, che sale piano e ricade di colpo; quadra, che salta fra due valori; caso morbido, che a ogni giro sceglie un punto nuovo e ci scivola. Nelle posizioni intermedie le forme vicine si mescolano.

## Controlli

- **Velocità**: quanti giri al secondo, in hertz. 0,5 è un giro ogni due secondi, 0,05 uno ogni venti. A 126 bpm otto battute durano circa 15 secondi, cioè 0,066 Hz.
- **Forma**: da sinusoide a caso morbido, passando per triangolo, dente di sega e quadra.
- **Ampiezza**: quanto è grande l'onda. A 1 va da -1 a 1; più in basso il movimento si stringe intorno allo zero.
- **Seme**: il punto di partenza del caso morbido. Due Maree con lo stesso seme vagano uguali; con semi diversi ognuna fa la sua strada.

## Prese

- **Reset** (ingresso): un impulso fa ripartire il giro dall'inizio. Collegato a un [Ingranaggio](divider) tiene la Marea a tempo con la musica.
- **Uscita**: l'onda lenta, da mandare al CV taglio del [Prisma](ladder), al CV forma del [Cristallo](osc) o, attraverso una [Leva](attenuverter), all'Altezza.

## Da provare

- Velocità 0,07 e Uscita al CV taglio del Prisma, con Quantità modulazione a 2: il filtro si apre e si chiude in circa otto battute.
- Forma tutta a destra, Velocità 0,3 e Uscita al CV forma del Cristallo: il timbro cambia sempre, senza mai ripetersi.
- Velocità 5 e Uscita in una Leva con Quantità 0,02 e poi all'Altezza: un vibrato leggero.
