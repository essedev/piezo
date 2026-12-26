# Rosario
sequenziatore a 16 passi

Una corona di sedici grani da far scorrere fra le dita, uno a ogni colpo del Clock. Il Rosario è un sequenziatore come il [Carillon](sequencer), ma ogni passo ha anche un accento, una durata e un caso, la probabilità di suonare: la dinamica di un ritmo senza bisogno di porte logiche.

## Come funziona

A ogni fronte di salita del Clock il Rosario va al passo successivo, fino a Passi, poi ricomincia. Se il passo è Attivo e passa il suo Caso, apre il Gate per la sua Durata, una parte del tempo fra due colpi del Clock: 0,5 è metà passo, 1 tutto il passo meno un campione, così il passo dopo riparte. Il primo passo, quando il Rosario non sa ancora quanto dura un passo, tiene il Gate aperto quanto il Clock.

L'Altezza è la Nota del passo, la Velocità è 1 sui passi con l'Accento e Senza accento sugli altri: portata al Controllo di una [Valvola](vca) o a un parametro, fa i colpi forti e quelli deboli.

Il Caso si tira a ogni passo con un generatore con il suo Seme, lo stesso nella pagina e nei render: ripartendo da capo con lo stesso Seme, il Rosario salta gli stessi passi negli stessi giri. Si tira anche sui passi spenti, così cambiare un passo non sposta i salti degli altri.

## Controlli

- **Nota 1-16**: l'altezza di ogni passo, in semitoni da -24 a 24.
- **Attivo 1-16**: se il passo suona.
- **Accento 1-16**: se il passo è forte.
- **Durata 1-16**: quanto resta aperto il Gate, da 0,05 a 1 del passo.
- **Caso 1-16**: la probabilità che il passo suoni, da 0 (mai) a 1 (sempre).
- **Passi**: quanti passi fa il giro, da 1 a 16.
- **Senza accento**: la Velocità dei passi senza accento, da 0 a 1.
- **Seme**: cambia quali passi il Caso fa saltare.

Ogni manopola si può anche muovere con un cavo collegato direttamente a lei.

## Prese

- **Clock**: ogni fronte di salita fa un passo, per esempio da un [Pendolo](clock).
- **Reset**: riporta il giro al primo passo.
- **Altezza**: la nota del passo.
- **Gate**: aperto per la durata del passo, se suona.
- **Velocità**: 1 sui passi con l'accento, Senza accento sugli altri.

## Da provare

- Un Pendolo in sedicesimi, il Gate a un [Tamburo](drum), la Velocità al Controllo di una Valvola dopo il Tamburo: accenti sul primo e sul quinto passo, Senza accento a 0,4, ed ecco un charleston che respira.
- Caso a 0,6 sui passi dispari: lo stesso ritmo, che a ogni giro perde colpi diversi. Il Seme decide quali: a ogni ascolto sono gli stessi, finché non lo cambi.
- Durate corte sui passi pari e lunghe sui dispari verso un [Respiro](env) con Sostegno alto: un basso che alterna note staccate e legate.
