# Corda
corda pizzicata

Pizzica una corda di chitarra: vibra forte, poi si calma piano piano fino al silenzio. La Corda fa proprio questo, e a ogni gate che riceve dà un nuovo colpo di plettro.

## Come funziona

Quando il Gate si apre, la Corda lancia un breve soffio di rumore, lungo quanto una sola vibrazione, dentro un anello che lo fa girare su sé stesso. A ogni giro il soffio si ripete, e ripetendosi diventa una nota: tanti giri al secondo, tanto acuta la nota. A ogni giro un filtro toglie un po' di acuti, come fa l'aria con una corda vera, così il suono parte brillante e si addolcisce mentre si spegne. In gergo è l'algoritmo di Karplus-Strong, dal nome dei due ricercatori che lo inventarono nel 1983.

L'anello è accordato con precisione al centesimo di semitono: la Corda suona intonata con il [Cristallo](osc) e con le altre voci.

## Controlli

- **Intonazione**: sposta la nota in semitoni, per accordare la Corda o farla suonare un'ottava sotto (-12).
- **Durata**: in quanti secondi la nota si spegne. Pochi decimi sono un pizzicato secco, come un contrabbasso stoppato; trenta secondi una corda d'arpa che non vuole fermarsi.
- **Brillantezza**: quanto è chiaro il colpo e quanto a lungo restano gli acuti. Bassa, un tocco morbido col polpastrello; alta, un plettro di metallo su una corda tesa.
- **Posizione**: dove la corda viene pizzicata. Vicino al ponticello (a sinistra) il suono è sottile e nasale; a metà corda (a destra) è tondo e cavo, perché mancano gli armonici pari, come un clarinetto.
- **Livello**: quanto forte esce la nota.
- **Seme**: il punto di partenza del soffio di rumore. Ogni pizzico è un po' diverso dal precedente, come con una mano vera; lo stesso Seme ripete la stessa serie di pizzichi.

## Prese

- **Altezza** (ingresso): la nota da suonare, dalla [Tastiera](keyboard) o dal [Carillon](sequencer).
- **Gate** (ingresso): ogni volta che si apre è un pizzico. Quanto resta aperto non conta: la nota si spegne secondo la Durata.
- **Uscita**: la vibrazione della corda.

## Da provare

- Il [Carillon](sequencer) sull'Altezza e il suo gate sul Gate, Durata a 1 s: un'arpa che suona da sola. Aggiungi la [Grotta](reverb) per una sala grande.
- Durata a 0,2 s, Brillantezza bassa e Intonazione a -24: un basso pizzicato, secco e profondo.
- Due Corde sulla stessa nota, una con Intonazione a 0,1, e una [Moneta](coin) prima del Gate di una delle due: un mandolino che a volte raddoppia il colpo.
