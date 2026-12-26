# Valle
eco

Grida in una valle e la voce torna indietro, poi ancora, ogni volta più piano e più lontana. La Valle fa tornare il suono dopo un tempo che scegli, e lo fa tornare di nuovo finché non si spegne.

## Come funziona

Tiene in memoria il suono e lo rimanda fuori dopo il Tempo scelto. Una parte di quello che esce rientra, così l'eco si ripete: ogni giro passa da un filtro che toglie un po' di acuti, e le ripetizioni si fanno più scure man mano che si allontanano, come quelle dei vecchi echi a nastro. Se giri il Tempo mentre le ripetizioni suonano, l'altezza si piega per un attimo, come un nastro che rallenta. In gergo è un delay.

## Controlli

- **Tempo**: dopo quanto torna l'eco, in secondi. Pochi centesimi raddoppiano il suono, mezzo secondo è un'eco vera, due secondi una risposta lontana.
- **Ripetizioni**: quanta parte dell'eco rientra. A zero torna una volta sola, vicino al massimo continua a lungo.
- **Tono**: quanto restano chiare le ripetizioni, in hertz. Basso, l'eco si scurisce in fretta.
- **Mix**: quanto eco rispetto al suono diretto.

## Prese

- **Ingresso**: il suono da far tornare.
- **Uscita**: il suono diretto insieme alle sue eco, da mandare alla [Grotta](reverb) o all'[Altoparlante](output).

## Da provare

- Tempo pari a tre ottavi del Pendolo (a 120 bpm sono 0,75 s): le eco cadono fuori battuta e intrecciano la melodia con sé stessa.
- Ripetizioni a 0,85 e Tono a 1500 Hz: le note si allungano in una scia scura che dura secondi.
- Gira il Tempo mentre suona, per sentire il nastro che si piega. Poi lascialo fare a una [Marea](lfo) lenta: un cavo può finire anche su una manopola, e con una profondità piccola l'eco ondeggia appena, come un nastro consumato.
