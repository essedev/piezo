# Altalena
dissolvenza

Su un'altalena a bilico quando un lato scende l'altro sale. L'Altalena fa lo stesso con due segnali: mentre uno si abbassa l'altro si alza, e in mezzo si sentono tutti e due. Va bene per i suoni come per i segnali di controllo.

## Come funziona

Riceve due segnali, A e B, e li mescola secondo la Miscela: a 0 esce solo A, a 1 solo B, a metà un po' di tutti e due. In gergo è un "crossfader".

La Curva dice come si dividono la scena. Lineare: a metà ciascuno è a metà volume. È la scelta giusta per i segnali di controllo, perché a metà strada dà proprio la media fra i due. Con due suoni diversi, però, a metà il volume cala un po'. A potenza costante i due restano più forti al centro, così il volume complessivo resta lo stesso per tutta la corsa: è la scelta giusta per passare da un suono all'altro.

## Controlli

- **Miscela**: dove sta l'altalena, da 0 (solo A) a 1 (solo B).
- **Curva**: lineare, per i segnali di controllo; a potenza costante, per i suoni.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei: una [Marea](lfo) nella Miscela fa dondolare l'Altalena da sola.

## Prese

- **A** (ingresso): il primo segnale, che si sente con la Miscela a 0.
- **B** (ingresso): il secondo segnale, che si sente con la Miscela a 1.
- **Uscita**: il miscuglio dei due.

## Da provare

- Due [Cristalli](osc) con forme diverse in A e B, Curva a potenza costante, una Marea lenta nella Miscela: il timbro va avanti e indietro fra i due, senza buchi di volume.
- Il suono asciutto in A e la stessa cosa passata da una [Grotta](reverb) in B: la Miscela diventa la quantità di riverbero, da girare mentre suoni.
- Due [Dadi](random) in A e B, Curva lineare, la Miscela mossa da un [Respiro](env): all'inizio di ogni nota comanda il primo Dado, alla fine il secondo.
