# Suonare
la tastiera del computer, le ottave e il MIDI

Le note entrano nella patch dalla [Tastiera](keyboard), il modulo che porta dentro quello che suoni tu. Senza una Tastiera nella patch i tasti non fanno niente: aggiungila dal catalogo e collegane l'**Altezza** e il **Gate**.

## La tastiera del computer

I tasti sono disposti come quelli di un pianoforte, su due file:

- La fila centrale suona i tasti bianchi: A è il Do, poi S, D, F, G, H, J, K per Re, Mi, Fa, Sol, La, Si e il Do sopra. L e il tasto dopo la L arrivano al Re e al Mi sopra.
- La fila sopra suona i neri: W, E tra Do, Re e Mi, poi T, Y, U tra Fa, Sol, La e Si, O e P nell'ottava sopra.
- Z abbassa di un'ottava, X alza. All'inizio A è il Do centrale, e puoi scendere o salire di tre ottave.

I tasti contano per la loro posizione, non per la lettera stampata: su una tastiera italiana il tasto dopo la L è la ò. Dalla tastiera del computer ogni nota ha la stessa forza; la **Velocità** cambia solo con una tastiera MIDI.

## Una nota alla volta, o più insieme

Appena aggiunta, la Tastiera è monofonica: suona una nota alla volta. Se ne premi un'altra mentre tieni la prima vince l'ultima, e lasciandola torni a quella di prima. Per suonare accordi alza la sua manopola **Voci**, fino a 16.

## Tastiere MIDI

Una tastiera MIDI collegata al computer suona subito, anche se la colleghi a pagina aperta. MIDI è il linguaggio con cui gli strumenti elettronici si scambiano le note dagli anni Ottanta, e nel browser c'è solo in Chrome: per questo piezo funziona in Chrome. La prima volta Chrome può chiederti il permesso di usare i dispositivi MIDI. Il pannello dell'audio, che si apre dal pallino di stato in alto a destra, dice quali dispositivi vede.

## Ascoltare un pezzo alla volta

Quando una patch suona più cose insieme, puoi sentirne una parte sola senza cambiare la patch. **Livelli**, nel menu Visualizza, elenca i suoni che si sommano in un Fiume o nell'Altoparlante, con il nome della cornice che li contiene o del modulo da cui partono. Ognuno ha due tasti, come su un mixer: **M** lo spegne, **S** lo mette in solo e spegne gli altri. Gli stessi comandi sono nel clic destro su un cavo. Con il clic destro su un modulo, **Ascolta qui** ti fa sentire solo la sua uscita, anche in mezzo a una catena: per esempio l'oscillatore prima del filtro.

È solo ascolto: la patch resta com'è, non c'è niente da salvare, e un momento registra sempre la patch intera. I cavi spenti diventano più scuri, e finché isoli qualcosa la barra in alto lo dice, con **Ascolta tutto** per tornare alla patch intera. Due suoni entrati nello stesso modulo, come due oscillatori nello stesso filtro, da lì in poi sono un suono solo: si separano soltanto ascoltando prima di quel modulo.

## Mentre suoni

- Il suono parte solo con l'audio avviato: il bottone **Avvia** in alto.
- Quando il focus è in un campo di testo, come la ricerca di Studio, i tasti scrivono e non suonano.
- Se l'audio ritarda molto, guarda il pannello dell'audio: con cuffie o casse Bluetooth la latenza sale intorno a un quarto di secondo, e non dipende da piezo.
