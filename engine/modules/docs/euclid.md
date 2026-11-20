# Telaio
ritmo euclideo

Sul telaio i fili dell'ordito sono tesi in fila, e la navetta li prende a intervalli regolari per tessere il disegno. Il Telaio fa lo stesso con i battiti: dice quanti colpi suonare in un giro di passi, e li distribuisce nel modo più uniforme possibile. Da questa sola regola escono molti ritmi della tradizione, dal tresillo cubano alla bossa nova.

## Come funziona

Ogni impulso sulla presa Clock fa avanzare di un passo. Il Telaio sparge i Colpi sui Passi lasciando fra un colpo e l'altro distanze quasi uguali: 4 colpi su 16 passi danno il quattro quarti dritto, 3 su 8 danno x..x..x. (il tresillo), 5 su 16 danno x..x..x..x..x... . Sui passi che hanno un colpo l'impulso del clock passa all'Uscita, largo com'è entrato; sugli altri resta fermo. In gergo è un "Euclidean rhythm", perché il conto è lo stesso dell'algoritmo di Euclide per il massimo comun divisore.

## Controlli

- **Passi**: quanti passi compongono il giro, da 1 a 32.
- **Colpi**: quanti di quei passi suonano, da 0 a 32. Più colpi che passi valgono come tutti i passi pieni.
- **Rotazione**: sposta il disegno in avanti di un passo per volta, da 0 a 31. Il ritmo resta lo stesso ma comincia in un punto diverso del giro: con 5 su 16 e Rotazione 2 diventa ..x..x..x..x..x. .

## Prese

- **Clock** (ingresso): ogni impulso è un passo, di solito da un [Pendolo](clock).
- **Reset** (ingresso): un impulso riporta al primo passo. Se arriva insieme a un battito del clock, quel battito diventa il primo passo.
- **Uscita**: gli impulsi dei passi che hanno un colpo, da mandare al Gate di un [Respiro](env) o al Clock di un [Carillon](sequencer).

## Da provare

- Due Telai sullo stesso [Pendolo](clock), uno con 3 colpi su 8 e uno con 5 su 16, a due Respiri e due Cristalli diversi: una cassa e un rullante che si intrecciano come in una percussione afrocubana.
- Uscita al Clock di un [Carillon](sequencer): la melodia avanza solo sui colpi, e lo stesso giro di note cambia andatura.
- Collega una [Marea](lfo) lenta alla Rotazione: il disegno scivola piano nel giro, e il ritmo cambia accento senza cambiare il numero di colpi.
