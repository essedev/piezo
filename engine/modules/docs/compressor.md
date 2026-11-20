# Diga
compressore

Una diga lascia scorrere il fiume finché è calmo, e trattiene l'acqua quando arriva la piena. La Diga fa lo stesso con il volume: i passaggi tranquilli passano com'erano, quelli forti vengono abbassati, e il suono diventa più compatto e regolare.

## Come funziona

La Diga ascolta di continuo quanto è forte il suono. Finché resta sotto la Soglia non lo tocca. Quando la supera, lo abbassa: con Rapporto 4, per ogni 4 decibel che il suono sale oltre la soglia, in uscita ne sale uno solo. L'abbassamento non è istantaneo: arriva nel tempo d'Attacco e se ne va nel tempo di Rilascio, e da questi due tempi dipende molto il carattere. Vicino alla soglia la Diga comincia a lavorare piano, senza uno scalino netto. I due lati vengono abbassati sempre insieme, guardando il più forte dei due, così un suono stereo non si sposta da una parte. Con Rapporto 20 la Diga diventa un muro: il suono non supera quasi più la soglia, ed è un limiter. Alla fine il Guadagno rialza tutto, per recuperare il volume perso.

## Controlli

- **Soglia**: il livello oltre il quale la Diga interviene, in decibel. Zero è il massimo; più è bassa, più suono viene compresso.
- **Rapporto**: quanto abbassa quello che supera la soglia. A 1 non fa niente, a 2-4 è una compressione morbida, a 20 un limiter.
- **Attacco**: quanto ci mette ad abbassare, in millesimi di secondo. Lungo, il primo colpo di ogni nota passa intatto e resta incisivo; corto, anche i colpi vengono schiacciati.
- **Rilascio**: quanto ci mette a lasciar tornare il volume, in millesimi di secondo. Corto il suono pompa, lungo resta più fermo.
- **Guadagno**: quanto rialzare il suono dopo la compressione, in decibel.

## Prese

- **Sinistra** (ingresso): il suono da comprimere, o l'unico se il Destra è libero: allora va su tutti e due i lati.
- **Destra** (ingresso): il lato destro, se il suono è già stereo.
- **Sinistra** (uscita): il lato sinistro, all'ingresso Sinistra dell'[Altoparlante](output).
- **Destra** (uscita): il lato destro.

## Da provare

- Note del [Carillon](sequencer) aperte da un [Respiro](env) con decadimento lungo, Soglia -30, Rapporto 6 e Attacco 20 ms: il colpo di ogni nota resta, e la coda si alza e si sente di più.
- Alla fine della patch, prima dell'[Altoparlante](output), Soglia -6 e Rapporto 20: un limiter che tiene a bada i picchi quando la [Grotta](reverb) e la [Valle](delay) si accumulano.
- Il [Fiume](mixer) con più voci nella Diga, Rilascio corto: quando entra la voce più forte le altre si abbassano e respirano con lei.
