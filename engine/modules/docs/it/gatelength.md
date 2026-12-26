# Clessidra
durata del gate

Una clessidra misura sempre lo stesso tempo, chiunque la giri e comunque la giri. La Clessidra fa lo stesso con i gate: qualunque gate le arrivi, lungo o corto, ne fa partire uno nuovo che dura quanto dici tu, dopo un'attesa che scegli tu.

## Come funziona

Quando un gate si apre sull'Ingresso, la Clessidra aspetta il Ritardo e poi apre l'Uscita per la Durata, indipendentemente da quanto resta aperto il gate che è entrato. Un gate nuovo la rigira: se l'Uscita era aperta si chiude, aspetta di nuovo il Ritardo e si riapre, così chi la segue sente una nota nuova. I controlli vengono letti all'arrivo del gate. In gergo fa da "gate delay" e da "gate length" insieme.

## Controlli

- **Ritardo**: i secondi di attesa prima che l'Uscita si apra, da 1 millesimo a 4 secondi. Al minimo l'Uscita parte quasi subito.
- **Durata**: i secondi in cui l'Uscita resta aperta, da 1 millesimo a 4 secondi.

## Prese

- **Ingresso**: il gate che gira la clessidra, da un [Pendolo](clock), dal gate di un [Carillon](sequencer) o dalla [Tastiera](keyboard).
- **Uscita**: il gate nuovo, da mandare al Gate di un [Respiro](env).

## Da provare

- Fra il gate del [Carillon](sequencer) e il [Respiro](env), con Durata corta: tutte le note diventano staccate, qualunque sia il tempo del [Pendolo](clock).
- Due Respiri sullo stesso gate, uno diretto e uno dopo una Clessidra con Ritardo 0,25: la seconda voce risponde alla prima come un'eco.
- Ritardo pari a mezzo battito del [Pendolo](clock), con Durata breve: un controtempo che cade sempre fra un battito e l'altro.
