# Ingranaggio
divisore

Due ruote dentate di misura diversa: mentre quella grande fa un giro, quella piccola ne fa quattro. L'Ingranaggio fa lo stesso con i battiti: ne riceve tanti e ne lascia passare uno ogni tanto, così un tempo veloce ne genera uno più lento, sempre allineato.

## Come funziona

Conta gli impulsi che arrivano sulla presa Clock e lascia passare il primo di ogni gruppo: con Rapporto 4 passa un impulso ogni quattro. L'impulso che esce è largo come quello che è entrato. Con un Pendolo ai sedicesimi e Rapporto 16 esce un impulso per battuta. Il Rapporto si ferma a 64: per frasi più lunghe si mettono due Ingranaggi in fila.

## Controlli

- **Rapporto**: ogni quanti impulsi ne passa uno, da 1 a 64. A 1 lascia passare tutto.

## Prese

- **Clock** (ingresso): gli impulsi da contare, di solito da un [Pendolo](clock).
- **Reset** (ingresso): un impulso ricomincia il conto, così il prossimo battito è il primo di un nuovo gruppo.
- **Uscita**: un impulso ogni Rapporto impulsi, da mandare al [Dado](random), al Reset di una [Marea](lfo) o al clock di un [Carillon](sequencer).

## Da provare

- Pendolo ai sedicesimi, Rapporto 16, Uscita al Clock del Dado e il Dado al CV taglio del Prisma, con Quantità modulazione a 2: il filtro cambia apertura a ogni battuta.
- Rapporto 32 nel Reset di una Marea lenta: il suo giro riparte ogni due battute, sempre allo stesso punto della musica.
- Uscita al Clock del Carillon: la sequenza avanza di un passo per battuta, e la melodia diventa un giro di accordi lento.
