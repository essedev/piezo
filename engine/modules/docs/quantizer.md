# Pentagramma
quantizzatore

Una melodia scritta su un pentagramma può stare solo sulle sue righe e nei suoi spazi, mai in mezzo. Il Pentagramma fa lo stesso con un segnale di controllo: qualunque valore entri, esce la nota più vicina della scala scelta.

## Come funziona

Legge il segnale che entra come un'altezza, cerca la nota più vicina della Scala a partire dalla Tonica e la tiene finché il segnale non si avvicina a un'altra. Così un [Dado](random) o una [Marea](lfo) che vagano liberi diventano una melodia sempre intonata. Ogni volta che la nota cambia, la presa Cambio manda un impulso breve: collegato al gate di un [Respiro](env), ogni nota nuova suona da sola.

## Controlli

- **Scala**: le note permesse. Cromatica le tiene tutte; maggiore e minore sono le scale classiche; dorica, frigia, lidia e misolidia sono i modi, ognuno col suo colore; penta magg e penta min hanno cinque note e non stonano mai; esatonale, tutta a toni interi, è sospesa e sognante.
- **Tonica**: la nota da cui parte la scala, da Do a Si.

## Prese

- **Ingresso**: il segnale da intonare, di solito un Dado con Su note spento o una Marea.
- **Uscita**: la nota della scala, da mandare all'Altezza del [Cristallo](osc).
- **Cambio**: un impulso a ogni nota nuova, da mandare al gate del Respiro.

## Da provare

- Dado con Su note spento e Ampiezza 1, Pentagramma in penta min: una melodia a caso che suona sempre bene.
- Una Marea lenta in caso morbido nell'Ingresso e Cambio al gate del Respiro: le note nascono solo quando la Marea passa da una all'altra, a tempi irregolari.
- Stessa patch, Scala da lidia a frigia: senti la stessa melodia cambiare luce.
