# Fornace
saturatore

In una fornace il vetro si scalda, si piega e cambia colore. La Fornace scalda il suono: lo spinge oltre il bordo, lo schiaccia e lo riempie di armonici, da un calore leggero fino a una distorsione piena.

## Come funziona

Un suono spinto troppo forte non ci sta più: le sue punte vengono schiacciate contro un tetto. Schiacciare l'onda la rende più quadrata e aggiunge armonici, ed è questo che chiamiamo saturazione o distorsione. La Curva dice come avviene: morbida, con le punte arrotondate come un nastro o una valvola; dura, con le punte tagliate di netto, più aggressiva; asimmetrica, con le due metà dell'onda schiacciate in modo diverso, che aggiunge anche gli armonici pari e suona più calda e un po' sporca. Alzando la Spinta il volume resta più o meno lo stesso e cresce solo il carattere. Dopo la saturazione il Tono toglie gli acuti più ruvidi. Gli armonici nuovi possono essere più acuti di quanto il campionamento digitale riesca a tenere, e tornerebbero indietro come frequenze stonate (l'aliasing). Per questo la Fornace non schiaccia un punto solo dell'onda, ma fa la media della curva fra un campione e il successivo: gli armonici troppo acuti si smorzano prima di ripiegarsi. In gergo è l'antialiasing ad antiderivata, ADAA.

## Controlli

- **Spinta**: quanto forte il suono entra nella saturazione, in decibel. Pochi decibel scaldano, sopra 20 distorcono.
- **Curva**: il modo di schiacciare l'onda: morbida, dura o asimmetrica.
- **Tono**: la frequenza oltre la quale la Fornace toglie gli acuti dopo la saturazione, in hertz. Basso, il suono diventa scuro e rotondo; alto, resta brillante e graffiante.
- **Mix**: quanto suono saturato rispetto a quello che entra. A metà il suono pulito resta sotto e la distorsione gli dà corpo.
- **Livello**: il volume in uscita.

## Prese

- **Ingresso**: il suono da scaldare.
- **Uscita**: il suono saturato.

## Da provare

- Fra il [Cristallo](osc) e il [Prisma](ladder), Spinta a 12 e Curva morbida: il filtro riceve un suono più denso e la risonanza canta di più.
- Dopo il Prisma, Curva dura e Spinta a 30: un basso acido che graffia, da domare con il Tono a 2000 Hz.
- Curva asimmetrica e Mix a 0,5 su un pad della [Grotta](reverb): la coda prende un calore da nastro senza perdere la sua pulizia.
