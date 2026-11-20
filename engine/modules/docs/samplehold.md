# Scatto
campiona e tieni

Una macchina fotografica non segue il movimento: a ogni scatto ferma un istante e lo tiene finché non scatti di nuovo. Lo Scatto fa lo stesso con un segnale di controllo: a ogni battito ne prende il valore e lo tiene fermo, così una curva che scorre diventa una scala di gradini.

## Come funziona

Guarda il segnale che entra nell'Ingresso e il gate che entra nella presa Clock. Nel modo campiona, a ogni battito (l'istante in cui il gate si apre) legge il valore dell'Ingresso e lo tiene in Uscita fino al battito dopo, qualunque cosa faccia nel frattempo il segnale. Nel modo segui, invece, l'Uscita copia l'Ingresso finché il gate resta aperto, e si ferma sull'ultimo valore quando il gate si chiude. In gergo il primo è un "sample and hold", il secondo un "track and hold". Prima del primo battito l'Uscita è a zero.

## Controlli

- **Modo**: campiona tiene il valore letto all'apertura del gate; segui accompagna il segnale mentre il gate è aperto e lo congela quando si chiude.

Come ogni manopola, anche il Modo si può muovere con un cavo collegato direttamente a lui.

## Prese

- **Ingresso**: il segnale da fotografare, per esempio una [Marea](lfo) o l'uscita di un [Respiro](env).
- **Clock** (ingresso): il gate che decide quando scattare, da un [Pendolo](clock), un [Ingranaggio](divider) o una [Moneta](coin).
- **Uscita**: il valore tenuto, a gradini.

## Da provare

- Una Marea lenta nell'Ingresso, un Pendolo nel Clock, l'Uscita in un [Pentagramma](quantizer) e poi all'Altezza di un [Cristallo](osc): la curva diventa una melodia che sale e scende per gradini, sempre a tempo e sempre intonata.
- Una Marea veloce, molto più rapida del Pendolo: i valori presi sembrano a caso, ma ripetono un disegno lungo che ritorna. Cambiando di poco la Velocità della Marea il disegno cambia del tutto.
- Modo segui, con il gate di un [Carillon](sequencer) nel Clock e una Marea nell'Ingresso, mandato al CV taglio di un [Prisma](ladder): il filtro si muove mentre la nota suona e resta fermo nelle pause.
