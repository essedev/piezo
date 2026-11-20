# Grandine
raffica

Un chicco di grandine non cade mai da solo: sul tetto arriva una raffica di colpi fitti. La Grandine trasforma un solo impulso in una raffica di impulsi ravvicinati, che possono anche accelerare o rallentare, come una pallina che rimbalza sempre più bassa.

## Come funziona

Quando un gate si apre sulla presa Trigger parte la raffica: tanti impulsi quanti sono i Colpi, uno ogni Distanza secondi. Ogni impulso resta acceso per una parte della distanza, quella che dice la Larghezza. Con l'Accelerazione le distanze si accorciano o si allungano lungo la raffica. I controlli vengono letti all'arrivo del trigger e valgono per tutta la raffica; un trigger nuovo interrompe quella in corso e ne fa partire un'altra. In gergo si chiama "burst" o "ratchet": nelle drum machine è il colpo ripetuto che fa rullare un charleston.

## Controlli

- **Colpi**: quanti impulsi ha la raffica, da 1 a 16.
- **Distanza**: i secondi fra l'inizio di un impulso e quello dopo, da 5 millesimi a 1 secondo. Corta, i colpi si fondono in un ronzio; lunga, diventano un ritmo.
- **Larghezza**: quanto resta acceso ogni impulso, come parte della distanza: 0,5 vuol dire acceso metà del tempo.
- **Accelerazione**: da -1 a 1. A 0 i colpi sono regolari; a 1 la raffica accelera, e l'ultima distanza è un quarto della prima; a -1 rallenta, e l'ultima è quattro volte la prima.

## Prese

- **Trigger** (ingresso): ogni gate che si apre fa partire una raffica, da un [Pendolo](clock), un [Ingranaggio](divider) o una [Moneta](coin).
- **Uscita**: gli impulsi della raffica, da mandare al Gate di un [Respiro](env).

## Da provare

- Fra una [Moneta](coin) e il [Respiro](env) di un suono corto, con 3 Colpi e Distanza 0,06: ogni tanto la nota si ripete in un piccolo rullo, come il ratchet di una drum machine.
- Accelerazione a 1, 12 Colpi e Distanza 0,2: il rimbalzo di una pallina che si ferma.
- Uscita al Clock di un [Carillon](sequencer): a ogni trigger la melodia corre avanti di qualche passo e poi aspetta.
