# Carillon
sequenziatore a 8 passi

Come il cilindro di un carillon che girando suona sempre la stessa melodia, il Carillon ripete un giro di otto note. Ogni battito del Pendolo lo fa avanzare di un passo.

## Come funziona

Ha otto passi in fila. A ogni impulso sulla presa Clock passa al passo successivo e manda all'uscita Altezza la nota di quel passo; se il passo è attivo apre anche il gate, per tutta la durata dell'impulso. Arrivato all'ultimo passo della lunghezza scelta ricomincia dal primo. Le note sono in semitoni rispetto al Do centrale: 0 è il Do, 7 il Sol sopra, -12 il Do un'ottava sotto.

## Controlli

- **Nota 1** … **Nota 8**: la nota di ogni passo.
- **Attivo 1** … **Attivo 8**: se il passo suona o resta in silenzio. Un passo spento è una pausa.
- **Lunghezza**: quanti passi compongono il giro, da 1 a 8. Con 5 o 7 il giro si sfasa rispetto al battito e crea ritmi zoppi.

## Prese

- **Clock** (ingresso): ogni impulso fa avanzare di un passo.
- **Reset** (ingresso): un impulso riporta al primo passo.
- **Altezza**: la nota del passo corrente, da mandare al Cristallo.
- **Gate**: aperto mentre suona un passo attivo, da mandare al Respiro.

## Da provare

- Collega anche la Tastiera all'Altezza del Cristallo: il tasto che premi traspone tutto il giro.
- Lunghezza a 5 con il Pendolo in sedicesimi: un giro che non torna mai uguale sul battito.
