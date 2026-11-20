# Arco
generatore di funzioni

Un arco sale, tocca il punto più alto e ridiscende. L'Arco disegna questa forma ogni volta che riceve un impulso, con un tempo per salire, uno per scendere e una curva a scelta. Lo stesso modulo fa da inviluppo, da rallentatore e, chiuso in giro su se stesso, da oscillatore lento.

## Come funziona

A ogni impulso nel Trigger l'Arco sale da dove si trova fino a 1 nel tempo di Salita, poi ridiscende nel tempo di Discesa. Alla fine della discesa dà un impulso breve sulla presa Fine ciclo. Gli impulsi che arrivano mentre sale vengono ignorati; uno che arriva mentre scende lo fa ripartire verso l'alto da lì.

Se all'Ingresso arriva un segnale e nessun impulso, l'Arco lo segue con i suoi tempi, come un [Miele](slew): sale al ritmo della Salita e scende al ritmo della Discesa. Dopo un impulso, la discesa torna verso quello che c'è all'Ingresso, zero se non c'è niente.

Con il Ciclo acceso, a ogni fine l'Arco riparte da solo: diventa un oscillatore lento con la salita e la discesa regolabili a parte, e la Fine ciclo batte una volta per giro. In gergo è un "function generator", come il celebre Maths.

## Controlli

- **Salita**: quanto ci mette a salire da 0 a 1, in secondi, da un millesimo a dieci.
- **Discesa**: quanto ci mette a scendere da 1 a 0, in secondi, da un millesimo a dieci.
- **Curva**: la forma del movimento, da -1 a 1. A zero è una retta. Verso 1 è esponenziale: la salita parte piano e accelera, la discesa cade svelta e poi si posa piano, come lo spegnersi di una corda. Verso -1 è logaritmica: la salita scatta e poi rallenta, la discesa resta in alto e poi cade.
- **Ciclo**: acceso, l'Arco riparte da solo alla fine di ogni giro; spento, aspetta un impulso.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei: un [Dado](random) nella Discesa fa ogni giro di una lunghezza diversa.

## Prese

- **Trigger** (ingresso): un impulso fa partire la salita, per esempio da un [Pendolo](clock) o dal gate di un [Carillon](sequencer).
- **Ingresso**: un segnale di controllo da seguire con i tempi di Salita e Discesa.
- **Uscita**: la forma, da 0 a 1 per un giro fatto partire da un impulso.
- **Fine ciclo**: un impulso breve alla fine di ogni discesa.

## Da provare

- Un Pendolo nel Trigger, Salita cortissima, Discesa a 0,3 e Curva a 0,7, l'Uscita alla Valvola e al CV taglio di un [Prisma](ladder): un suono pizzicato, più semplice e più svelto di un [Respiro](env).
- Ciclo acceso, Salita a 2 secondi e Discesa a 0,2: una [Marea](lfo) che sale piano e crolla, da mandare all'Altezza di un [Cristallo](osc) per una sirena che si ripete.
- Ciclo acceso, la Fine ciclo al Clock di un [Dado](random) e l'Uscita del Dado in un [Pentagramma](quantizer): una melodia il cui tempo segue i giri dell'Arco. Muovi la Salita e la melodia rallenta o accelera.
