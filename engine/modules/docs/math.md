# Abaco
operazioni

Sull'abaco si contano le palline per sommare, togliere, moltiplicare. L'Abaco fa i conti con i segnali di controllo: li somma, li scala, li sposta, li moltiplica, e dice quale dei due è più basso e quale più alto. Tante piccole utilità in un modulo solo.

## Come funziona

Prende i due segnali che arrivano in A e in B e dà quattro risultati insieme. L'Uscita è la loro somma moltiplicata per la Scala, più lo Spostamento. Il Prodotto è A per B: se uno dei due è zero, il prodotto è zero, così B fa da "rubinetto" per A. Minimo e Massimo danno il più basso e il più alto dei due, istante per istante. Una presa senza cavo vale zero.

Così lo stesso modulo fa molti mestieri. Senza cavi è una tensione ferma, lo Spostamento, utile per accordare o per tenere una manopola a un valore preciso. Con la Scala a -1 capovolge il segnale (in gergo un "inverter"). Con la Scala a 0,5 e due segnali dà la loro media, un miscuglio dei due.

## Controlli

- **Scala**: per quanto moltiplica la somma di A e B, da -2 a 2. Sotto zero la capovolge.
- **Spostamento**: quanto aggiunge alla fine, da -5 a 5 unità. Un'unità è un'ottava di altezza.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei.

## Prese

- **A** (ingresso): il primo segnale, per esempio una [Marea](lfo) o un [Respiro](env).
- **B** (ingresso): il secondo segnale.
- **Uscita**: (A + B) per la Scala, più lo Spostamento.
- **Prodotto**: A per B.
- **Minimo**: il più basso fra A e B.
- **Massimo**: il più alto fra A e B.

## Da provare

- La Tastiera in A, una Marea lenta e piccola in B, l'Uscita all'Altezza del [Cristallo](osc): la nota suonata con un vibrato sopra. Lo Spostamento a 1 la porta un'ottava su.
- Un Respiro in A e una Marea in B, il Prodotto al CV taglio di un [Prisma](ladder): il filtro trema solo mentre la nota respira, e si ferma quando il Respiro si chiude.
- Due [Dadi](random) con semi diversi in A e B, il Massimo in un [Pentagramma](quantizer) e al Cristallo: una melodia che preferisce le note alte, perché di due lanci tiene sempre il più alto.
