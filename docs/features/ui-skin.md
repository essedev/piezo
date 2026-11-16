# Skin della UI

Stato: esplorazione archiviata. Il tema attuale è un minimal tech provvisorio: moduli come dispositivi piatti con il pannello tinto dal colore della famiglia, neutri quasi neri, un accento arancione, cavi in sei colori, Geist e Geist Mono, tutto in `frontend/src/index.css`; la skin definitiva si riprende quando motore, canvas e ciclo con l'LLM funzionano. Grazie alla UI guidata dai dati (vedi [ARCHITECTURE.md](../ARCHITECTURE.md)) la skin è un tema da applicare, non una riscrittura.

## Il modulo di partenza: il cristallo

Il blocco che genera il segnale da cui parte tutto è un cristallo, e la metafora ha basi reali: nell'elettronica il riferimento di tempo è un cristallo di quarzo che vibra quando riceve corrente (effetto piezoelettrico, da cui il nome del progetto). Il cristallo non è decorazione: mostra il suono vero e, più avanti, l'emozione stimata (idee nel [BACKLOG](../BACKLOG.md)).

## Le tre direzioni esplorate

Stesso modulo in tutte le immagini: cristallo al centro, quattro manopole (PITCH, SHAPE, DRIFT, LEVEL), un interruttore, jack IN e OUT. I prompt sono in `ui-skin/prompts/`.

### A. Laboratorio alchemico-elettrico

Steampunk come materiale (ottone, rame, legno, vetro), cyberpunk solo come luce.

![Immagine singola, direzione A](ui-skin/a1-single.jpg)

![Trittico, direzione A](ui-skin/a-alchemical.jpg)

- La più coerente: tutte le varianti sono costruibili come UI.
- La terza variante (avorio, ottone, cristallo sotto campana di vetro) è la più leggibile.
- La seconda (rame con patina) ha le etichette poco leggibili.

### B. Cyberpunk dominante

![Trittico, direzione B](ui-skin/b-cyberpunk.jpg)

- Stile più freddo, ma con le idee funzionali migliori.
- Variante centrale: display numerici sopra le manopole, risolvono la precisione.
- Variante destra: forma d'onda proiettata intorno al cristallo, cioè il cristallo che mostra il suono.

### C. Pixel art in alta risoluzione

![Trittico, direzione C](ui-skin/c-pixel-art.jpg)

- Identità fortissima, ma la terza variante ha errori (etichette sbagliate e duplicate): la pixel art generata non resta coerente, servirebbe mano d'artista.
- La prima variante (calda) introduce un'idea utile: manopole su un lato, jack sull'altro.

## Combinazione proposta

Base A3 (avorio, ottone, cristallo sotto campana), con i display numerici di B2 resi come cifre nixie e la forma d'onda di B3 disegnata sulla campana. Steampunk come materiale, cyberpunk come informazione luminosa.

## Come si riprende

1. Un'immagine singola della combinazione, per fissare il riferimento.
2. Mock HTML con il cristallo come shader WebGL che reagisce a un oscillatore vero.
3. Tema applicato al rack esistente; verifica con una decina di moduli affiancati.

## Note sul metodo

- Immagini generate con Nano Banana Pro via OpenRouter: circa 0,14 $ per un'immagine a 2K, circa 0,25 $ per un trittico a 4K.
- I trittici (tre varianti dello stesso stile in un'immagine) risparmiano e aiutano il confronto; mai stili diversi nella stessa immagine, il modello li uniforma.
- Le immagini servono a scegliere lo stile, non sono il progetto: i dettagli si verificano nel mock in codice.
