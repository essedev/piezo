# Skin della UI

Stato: esplorazione archiviata. Il tema attuale è un minimal tech provvisorio: moduli come dispositivi piatti grafite, neutri quasi neri, un accento arancione, Geist e Geist Mono, tutto in `frontend/src/index.css`; la skin definitiva si riprende quando motore, canvas e ciclo con l'LLM funzionano. Grazie alla UI guidata dai dati (vedi [ARCHITECTURE.md](../ARCHITECTURE.md)) la skin è un tema da applicare, non una riscrittura.

## Colori del tema attuale

Scelti con il concept `docs/concepts/concept-b-colori.html` (variante D per i colori, alternativa 2 per il bottone info). Il perché è in [ARCHITECTURE.md](../ARCHITECTURE.md) #Decisioni chiave.

- **Un colore, un significato.** Il colore saturo è solo dei segnali, sui segni sottili: cavi e anelli delle prese. Audio `#ffd23f`, controllo `#4cc9f0`, gate `#ff5d8f` (`--color-signal-*`).
- **Pannelli grafite** (`--color-device`) per tutti i moduli. La famiglia è il colore del nome, a bassa saturazione (`--color-family-*`, OKLCH con luminosità 0,78-0,82 e croma 0,09-0,1); ingressi e uscite restano nell'inchiostro del pannello.
- **Cavi.** Il colore del cavo è il segnale della sua uscita, anche mentre lo si trascina (dall'uscita, o dall'ingresso da cui lo si stacca). Un cavo si stacca prendendone lo spinotto sull'ingresso, come su un modulare: sulla presa d'ingresso dove arriva un cavo il puntatore è una mano aperta, che si chiude mentre lo spinotto è tenuto; il cavo esce dall'ingresso e segue il puntatore restando attaccato alla sua uscita, con la stessa fune, che continua a oscillare senza scatti anche quando torna in una presa. Lasciato su un altro ingresso il cavo ci si sposta (un solo passo di annulla), sul vuoto o su una presa che non lo accetta si stacca, rimesso nel suo ingresso resta com'era. Su un ingresso con più cavi si prende l'ultimo collegato, quindi un cavo in più su un ingresso occupato si porta partendo dall'uscita; un'uscita, anche con dei cavi, è sempre il punto di partenza di un cavo nuovo. Un clic sullo spinotto seleziona il cavo come un clic sul nastro. La forma è un nastro stretto a due fili in un solo colore pieno, con un solco sottile più scuro fra i conduttori e uno spinotto mini dello stesso colore che segue la direzione del cavo (variante C1b di `docs/concepts/concept-a-cavi.html`). Gli impulsi che corrono mentre l'audio suona sono una tinta più chiara dello stesso colore, e oggi pulsano su tutti i cavi allo stesso modo: il livello per presa è nel [BACKLOG](../BACKLOG.md).
- **Logo.** Il wordmark "piezo" con la gamba della p come cavo che finisce nello spinotto (variante F1 di `docs/concepts/concept-a-logo.html`), nel componente `Wordmark` di `frontend/src/features/workspace/components/chrome.tsx` con i colori del tema; la favicon (`frontend/public/favicon.svg`) è la sola p.
- **Prese.** L'anello prende il segnale che la presa porta o si aspetta, smorzato verso il bordo del pannello; al passaggio del puntatore, o quando un cavo ci arriva, si accende pieno. Il titolo della presa dice etichetta e segnale.
- **Legenda.** I tre segnali (audio, controllo, gate) in una striscia sopra la minimappa, larga quanto lei e con la stessa cornice, così le due si leggono come un blocco solo. Nella vista immersiva resta nascosta con la minimappa e compare con lei quando il puntatore arriva nell'angolo in basso a destra.
- **Accento arancione** solo per LED, archi delle manopole e selezione. Nessun cavo e nessuna famiglia lo usano.
- **Barra del workspace.** Una riga sola: a sinistra logo, menu e nome della patch (si accorcia per primo), a destra le note suonate, il bottone Avvia/Ferma e lo stato dell'audio (livello sottile e un pallino: verde in funzione con almeno una tastiera MIDI collegata; ambra con MIDI non disponibile o ancora in attesa del permesso, eventi persi o nessuna tastiera MIDI collegata, anche se la tastiera del computer suona; rosso in errore; `--color-ok` e `--color-warn` solo lì), che apre il pannello Audio con latenza, frequenza, MIDI e livelli. Il pallino segue le tastiere collegate e scollegate mentre l'audio suona. Nel menu principale la barra mostra solo lo stato dell'audio: l'audio si avvia dal bottone Ascolta della patch aperta, che mentre suona diventa Ferma. Niente piè di pagina: i comandi stanno in Aiuto e in "?", e con una Tastiera e l'audio acceso compare una riga sola su come suonare, che si chiude e resta chiusa nel browser.
- **Scheda Studio.** Il tipo del modulo ("oscillatore") è il bottone che apre la sua scheda: sottolineato a puntini sempre, al passaggio o con il fuoco si schiarisce e la sottolineatura diventa piena e arancione. È un bottone vero, raggiungibile con Tab, con il nome accessibile "Apri la scheda di <nome> in Studio", e non trascina il modulo. Dal menu del tasto destro del modulo resta la voce "Studio".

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
