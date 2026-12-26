# Brace
filtro saturo

Una brace sembra spenta, ma basta soffiarci sopra perché torni rossa e scoppietti. La Brace è un filtro caldo e sporco: con poca risonanza scurisce il suono, alzandola si accende, e verso il massimo urla da sola.

## Come funziona

Come il [Prisma](ladder) e la [Lente](svf), la Brace lascia passare una parte delle frequenze e attenua il resto. La differenza sta nel carattere. Il suono entra spinto in una leggera saturazione, che arrotonda le punte dell'onda e aggiunge armonici. Poi passa in un filtro che rimanda indietro parte della sua uscita: è la risonanza. Lungo quel giro c'è un'altra saturazione, che tiene a freno il suono quando la risonanza si gonfia, così la Brace può urlare senza mai esplodere. Nell'ultimo decimo della manopola il filtro oscilla da solo, a una nota pari al taglio. È il filtro del Korg MS-20, in gergo "Sallen-Key" o "Korg 35". In passa-basso toglie 12 dB per ottava; in passa-alto è più dolce, 6 dB per ottava, come sull'originale. La saturazione d'ingresso fa la media della curva fra un campione e il successivo, invece di prenderla in un punto solo: così gli armonici troppo acuti per il campionamento si smorzano prima di ripiegarsi in frequenze stonate (l'aliasing). In gergo è l'antialiasing ad antiderivata, ADAA. Quella dentro il giro lavora su un suono già filtrato, con pochi acuti da ripiegare.

## Controlli

- **Taglio**: la frequenza oltre la quale il suono si attenua, in hertz.
- **Risonanza**: quanto il filtro enfatizza le frequenze vicine al taglio. Da 0,9 in su basta un suono qualunque per accenderla, e poi la Brace fischia da sola, anche quando l'ingresso torna in silenzio.
- **Spinta**: quanto forte il suono entra nella saturazione, in decibel. A zero la colora appena, in alto la riempie di armonici e la schiaccia.
- **Modo**: passa-basso, che tiene i bassi e scurisce, o passa-alto, che tiene gli acuti e assottiglia.
- **Quantità modulazione**: di quante ottave il segnale sulla presa CV taglio sposta il taglio. Parte da zero, e a zero il segnale non fa niente; negativa, sposta il taglio al contrario.

## Prese

- **Ingresso**: il suono da filtrare.
- **CV taglio** (ingresso): un segnale che muove il taglio, in ottave, per esempio il [Respiro](env).
- **Uscita**: il suono filtrato e scaldato.

## Da provare

- Un [Cristallo](osc) grave nella Brace, Risonanza a 0,85 e Spinta a 18: con un [Respiro](env) nel CV taglio e Quantità modulazione a 3 ogni nota ruggisce e si richiude.
- Risonanza al massimo e un solo colpo corto nell'ingresso, per esempio un [Tamburo](drum), per accenderla: la Brace diventa un oscillatore e non smette più. Collega l'Altezza della [Tastiera](keyboard) a CV taglio con Quantità modulazione a 1 e suonala.
- Modo passa-alto, Taglio a 400 Hz e Risonanza a 0,7 su un accordo della [Grotta](reverb): il riverbero perde il fango dei bassi e resta un alone metallico.
