# Nebbia
diffusore

Nella nebbia le forme si vedono ancora, ma i contorni si sciolgono. La Nebbia fa lo stesso con il suono: un colpo secco diventa una piccola nuvola, morbida e vicina, che si spegne quasi subito invece di lasciare una coda lunga come un riverbero.

## Come funziona

Il suono passa attraverso una fila di stadi, fino a otto per lato. Ogni stadio lo ritarda di pochi millesimi di secondo e lo rimescola con sé stesso, senza cambiarne il colore né il volume: sposta solo nel tempo le sue parti, un po' in avanti e un po' indietro. Un attacco netto, che era tutto in un istante, si sparpaglia così in una manciata di rimbalzi fittissimi. I ritardi dei vari stadi non sono mai multipli l'uno dell'altro, e sono diversi a sinistra e a destra: i rimbalzi non si allineano, e i due lati suonano un po' diversi anche se entra un suono solo. In gergo è un diffusore, una catena di filtri passa-tutto (all-pass), lo stesso mattone che sta dentro i riverberi.

## Controlli

- **Ampiezza**: quanto sono lunghi i ritardi. Bassa, la nuvola è stretta e un po' metallica; alta, il colpo si allarga fino a un decimo di secondo e oltre.
- **Diffusione**: quanto ogni stadio rimescola il suono. A zero gli stadi lo ritardano soltanto, e l'attacco resta netto; verso il massimo si scioglie del tutto.
- **Stadi**: quanti stadi usare, da 1 a 8. Ognuno in più rende la nuvola più fitta e un po' più lunga; cambiarlo mentre suona non fa scatti.
- **Movimento**: quanto i ritardi ondeggiano piano nel tempo. Toglie quel suono di tubo che una nuvola ferma può avere, e la rende viva.
- **Mix**: quanta nebbia rispetto al suono diretto. A zero passa solo il suono com'è, a uno solo la nuvola.

## Prese

- **Sinistra** (ingresso): il suono da sciogliere, o l'unico se il Destra è libero: allora va su tutti e due i lati.
- **Destra** (ingresso): il lato destro, se il suono è già stereo.
- **Sinistra** (uscita): il lato sinistro, all'ingresso Sinistra dell'[Altoparlante](output) o di un altro modulo stereo.
- **Destra** (uscita): il lato destro.

## Da provare

- Prima della [Grotta](reverb): la Nebbia ammorbidisce gli attacchi e la coda della Grotta parte già piena, senza i primi rimbalzi staccati.
- Note brevi di un [Cristallo](osc) aperte da un [Respiro](env) veloce, Stadi a 8, Diffusione al massimo e Mix a 1: ogni nota diventa un soffio, come un colpo di spazzola.
- Dopo la [Valle](delay), con Ampiezza bassa: le eco perdono lo spigolo e si fondono una nell'altra.
