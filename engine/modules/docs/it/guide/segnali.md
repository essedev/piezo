# I segnali
audio, controllo e gate, e i colori dei cavi

Sui cavi scorrono numeri che cambiano nel tempo, ma non tutti si usano allo stesso modo. piezo ne distingue tre tipi, e ogni cavo prende il colore del segnale che esce dalla sua uscita. La legenda è sopra la minimappa, in basso a destra.

## Audio, giallo

Un segnale che oscilla centinaia o migliaia di volte al secondo: è il suono vero e proprio, quello che arriva alle casse. Esce dal [Cristallo](osc), passa dal [Prisma](ladder) e dalla [Valvola](vca), finisce nell'[Altoparlante](output).

## Controllo, azzurro

Un valore che si muove lentamente o resta fermo, e dice a un altro modulo come comportarsi: che nota suonare, quanto aprire, quanto filtrare. Sono segnali di controllo l'altezza delle note, la forma del [Respiro](env), i lanci del [Dado](random), la velocità con cui premi un tasto. Nei synth classici si chiamano CV, da control voltage, tensione di controllo.

## Gate, rosa

Un segnale che vale solo acceso o spento, 1 o 0. Il gate della Tastiera resta acceso finché tieni premuto un tasto; il [Pendolo](clock) manda impulsi regolari, accesi per metà del tempo e spenti per l'altra metà. Il gate dice quando succede qualcosa: quando una nota inizia, quando finisce, quando avanzare di un passo.

## L'altezza delle note

L'altezza viaggia come un numero: 0 è il Do centrale, ogni unità in più è un'ottava sopra, ogni unità in meno un'ottava sotto. Un semitono vale un dodicesimo di unità. Per questo sommare due altezze traspone: il [Carillon](sequencer) suona il suo giro, la Tastiera aggiunge la nota che premi, e il giro sale o scende.

## Collegare segnali diversi

Gli ingressi dicono che segnale si aspettano, e l'anello di ogni presa ha il suo colore, così vedi dove va un gate prima di collegarlo. Ma qualunque uscita può andare in qualunque ingresso: un'onda audio in un ingresso di controllo lo muove così in fretta che il risultato diventa un timbro nuovo.
