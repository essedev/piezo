# Dado
valori casuali

A ogni battito il Dado viene lanciato e tiene il risultato fino al lancio successivo. Porta il caso dentro la patch, ma un caso che si può ripetere: lo stesso seme dà sempre la stessa sequenza di lanci.

## Come funziona

Quando arriva un impulso sulla presa Clock sceglie un valore a caso e lo tiene fermo fino al prossimo impulso: in gergo è un "sample and hold". Il valore va da meno l'ampiezza a più l'ampiezza, in ottave. Con Su note acceso il valore si aggancia ai semitoni, così mandato al Cristallo suona sempre note intonate.

## Controlli

- **Ampiezza**: quanto lontano possono andare i lanci, in ottave.
- **Su note**: acceso, i valori cadono sui semitoni; spento, possono stare in mezzo.
- **Seme**: il punto di partenza della sequenza. Due Dadi con lo stesso seme lanciano uguale; cambiarlo fa ripartire una sequenza nuova.

## Prese

- **Clock** (ingresso): ogni impulso è un lancio.
- **Uscita**: il risultato dell'ultimo lancio.

## Da provare

- Manda l'Uscita all'Altezza del Cristallo con Su note acceso: una melodia che si inventa da sola.
- Mandala a CV taglio del Prisma, con Quantità modulazione a 2: il timbro cambia a ogni battito.
