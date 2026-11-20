# Mosaico
riduttore di bit

Un mosaico ricompone un'immagine con tessere quadrate: da lontano la riconosci, da vicino vedi i gradini. Il Mosaico fa lo stesso con il suono: lo ricostruisce con pochi gradini, come i campionatori degli anni Ottanta e le console dei videogiochi.

## Come funziona

Il suono digitale è una fila di numeri, uno per campione, decine di migliaia al secondo. Il Mosaico lo impoverisce in due modi. I Bit dicono quanti valori diversi può avere ogni numero: con 16 bit sono decine di migliaia, e non senti la differenza; con 8 resta un fruscio granuloso; con 2 o 3 l'onda diventa una scala di pochi gradini, aspra e rumorosa. Il Campionamento dice quante volte al secondo il Mosaico prende un numero nuovo: fra un prelievo e l'altro tiene fermo l'ultimo. Abbassandolo il suono si riempie di frequenze riflesse che non c'erano, metalliche e stonate. È lo stesso aliasing che gli altri moduli cercano di evitare: qui è proprio il suono che cerchi. Al massimo dei Bit e del Campionamento il suono passa quasi intatto.

## Controlli

- **Bit**: quanti livelli può avere l'onda, da 1 a 16. Anche i valori in mezzo funzionano, così puoi scendere in modo continuo.
- **Campionamento**: quante volte al secondo il Mosaico prende un valore nuovo, in hertz. Sotto i 4000 Hz il suono si sbriciola.
- **Mix**: quanto suono a mosaico rispetto a quello che entra. A zero passa solo l'originale, a uno solo quello ridotto.

## Prese

- **Ingresso**: il suono da ridurre.
- **Uscita**: il suono a gradini.

## Da provare

- Un [Cristallo](osc) nel Mosaico con Bit a 4 e Campionamento a 8000 Hz: un suono da console portatile.
- Una [Marea](lfo) lenta sul Campionamento: il suono passa da pulito a sbriciolato e ritorna, come una radio che perde il segnale.
- Dopo la [Grotta](reverb), Bit a 6 e Mix a 0,4: la coda del riverbero diventa granulosa, come un vecchio campionatore.
