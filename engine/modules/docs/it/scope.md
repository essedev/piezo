# Oblò
oscilloscopio

Dall'oblò di una nave vedi il mare muoversi. L'Oblò ti fa vedere la forma di un segnale mentre suona: un'onda di un oscillatore, la curva di un inviluppo, i gradini di un Dado.

## Come funziona

L'Oblò disegna il segnale che arriva in A, e quello in B sopra di lui con un altro colore, per il tempo della Finestra. Ogni disegno comincia nel punto in cui A sale passando per lo zero: così un'onda che si ripete sta ferma sullo schermo invece di scorrere. Se A non passa mai per lo zero, per esempio un inviluppo che resta sopra, l'Oblò ricomincia comunque dopo due finestre. Sotto ogni traccia c'è il picco del segnale, il valore più alto degli ultimi istanti. In gergo è un oscilloscopio. Non cambia niente nel suono: puoi collegarlo dove vuoi per guardare, e se riceve più voci le somma.

## Controlli

- **Finestra**: quanto tempo mostra, da 1 millisecondo a 2 secondi. Pochi millisecondi per vedere la forma di un'onda, qualche centinaio per un inviluppo o una modulazione lenta.
- **Zoom**: quanto ingrandisce in altezza. Alza lo Zoom per un segnale debole, abbassalo per uno che esce dallo schermo.

## Prese

- **A**: il segnale principale, quello che fa partire il disegno.
- **B**: un secondo segnale da confrontare con il primo, per esempio prima e dopo un filtro.

## Da provare

- Il [Cristallo](osc) in A, e muovi la Forma: vedi il dente di sega diventare un'onda quadra.
- Il [Cristallo](osc) in A e il [Prisma](ladder) in B, Finestra a 10 ms: abbassando il Taglio vedi gli spigoli arrotondarsi.
- L'uscita del [Respiro](env) in A con Finestra a 1 secondo: vedi la salita, la discesa e il rilascio di ogni nota.
