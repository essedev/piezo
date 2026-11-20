# Soglia
comparatore

Una porta con la soglia rialzata: passa solo chi alza il piede abbastanza. La Soglia guarda un segnale di controllo e apre un gate quando il segnale supera un livello, poi lo richiude quando ci torna sotto. Trasforma una curva in un sì o un no.

## Come funziona

Confronta il segnale dell'Ingresso con il Livello. Sopra, il Gate è aperto; sotto, è chiuso. L'Inverso fa il contrario: aperto quando il Gate è chiuso. In gergo è un comparatore.

Un segnale che passa lento sul Livello, con un po' di tremolio, lo attraverserebbe avanti e indietro molte volte, e il Gate sbatterebbe. L'Isteresi lo evita: è una fascia attorno al Livello. Per aprirsi il segnale deve salire sopra il Livello più metà dell'Isteresi, per chiudersi deve scendere sotto il Livello meno metà; dentro la fascia il Gate resta com'era. In gergo questo comportamento si chiama "Schmitt trigger".

## Controlli

- **Livello**: il valore da superare, da -5 a 5. Uno zero divide una [Marea](lfo) in due metà uguali.
- **Isteresi**: quanto è larga la fascia attorno al Livello, da 0 a 2. A zero il Gate scatta appena il segnale passa il Livello; più larga, più il segnale deve decidersi prima di farlo cambiare.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei.

## Prese

- **Ingresso**: il segnale da confrontare, per esempio una Marea, un [Respiro](env) o un [Dado](random).
- **Gate**: aperto mentre il segnale è sopra il Livello.
- **Inverso**: aperto mentre il segnale è sotto, il contrario del Gate.

## Da provare

- Una Marea lenta nell'Ingresso, il Gate a un [Respiro](env): una nota lunga ogni volta che la Marea sale sopra lo zero. Alza il Livello e le note si accorciano.
- Una Marea a forma casuale nell'Ingresso, Livello a 0,5: gate che arrivano senza un tempo fisso, da mandare al Clock di un [Dado](random) per una melodia che cambia quando vuole lei.
- Gate e Inverso a due Respiri, ciascuno con la sua voce: quando una suona l'altra tace, e si danno il cambio seguendo la Marea.
