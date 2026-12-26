# Memoria
registro a scorrimento

Una fila di sedici caselle, ognuna accesa o spenta, che scorre di un posto a ogni battito: quello che esce da un capo rientra dall'altro. La Memoria ricorda così una piccola frase e la ripete, e con la manopola Cambio decidi quanto deve dimenticarla. Fra una melodia che si ripete identica e una che non torna mai uguale c'è tutto lo spazio in mezzo.

## Come funziona

A ogni impulso sulla presa Clock le caselle avanzano di un posto. La casella che esce dal giro, alla posizione della Lunghezza, rientra in testa: così il giro si ripete ogni Lunghezza battiti. Prima di rientrare può essere girata, da accesa a spenta o al contrario, con la probabilità del Cambio. Le otto caselle più nuove, lette come un numero, diventano il valore in uscita. In gergo è una "Turing machine", dal nome di un modulo famoso che a sua volta lo prende da Alan Turing. Il caso è ripetibile: lo stesso Seme dà sempre lo stesso giro e gli stessi cambi.

## Controlli

- **Lunghezza**: dopo quanti passi il giro si ripete, da 2 a 16.
- **Cambio**: quanto il giro dimentica. A 0 è bloccato e si ripete identico per sempre; a 0,5 ogni passo è nuovo, del tutto a caso; a 1 ogni casella si capovolge a ogni giro, così la frase torna uguale ogni due giri, lunga il doppio. Con valori piccoli, come 0,1, la frase cambia una nota ogni tanto.
- **Estensione**: quanto è ampio il valore in uscita, in ottave, da 0 a 4.
- **Partenza**: centro fa muovere il valore sopra e sotto lo zero, cioè attorno al Do centrale; zero lo fa partire da lì e salire.
- **Seme**: il punto di partenza del giro e dei cambi. Due Memorie con semi diversi raccontano frasi diverse.

## Prese

- **Clock** (ingresso): ogni impulso fa scorrere le caselle di un posto.
- **Uscita**: il valore delle otto caselle più nuove, fermo fino al battito successivo. Passato da un [Pentagramma](quantizer) suona note intonate.
- **Gate**: lascia passare l'impulso del clock quando la casella appena entrata è accesa, da mandare al Gate di un [Respiro](env).

## Da provare

- Uscita a un [Pentagramma](quantizer) in pentatonica minore e poi all'Altezza di un [Cristallo](osc), con Cambio a 0,1: una melodia che si ripete e ogni tanto cambia una nota. Quando ti piace, porta Cambio a 0 per tenerla.
- Gate al Gate di un [Respiro](env) che apre una [Valvola](vca): le note suonano solo sulle caselle accese, e il ritmo nasce dallo stesso giro della melodia.
- Cambio a 1 con Lunghezza 8: la frase dura sedici battiti, e la seconda metà è il negativo della prima.
