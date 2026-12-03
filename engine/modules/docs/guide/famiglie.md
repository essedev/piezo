# Famiglie e comportamenti
cosa dicono il colore del nome e il LED

Ogni modulo dichiara due cose di sé: a quale famiglia appartiene, cioè cosa fa nel suono, e come si comporta. Le vedi sul modulo stesso, e nella scheda di Studio in alto.

## Le famiglie

Il nome del modulo ha il colore della sua famiglia, sempre tenue, perché i pannelli restano tutti grafite.

- **Tempo**, ocra: scandisce il tempo e fa avanzare la musica. Il [Pendolo](clock), il [Carillon](sequencer), il [Rosario](pattern), l'[Ingranaggio](divider), il [Telaio](euclid), la [Grandine](burst) e la [Clessidra](gatelength).
- **Caso**, lilla: porta valori imprevisti, ma ripetibili. Il [Dado](random), la [Moneta](coin) e la [Memoria](turing).
- **Modulazione**, verde salvia: muove, dosa e sposta i segnali di controllo. La [Marea](lfo), la [Leva](attenuverter), il [Pentagramma](quantizer), lo [Scatto](samplehold), il [Miele](slew), l'[Abaco](math), l'[Altalena](crossfade), la [Soglia](comparator), il [Bivio](logic) e l'[Arco](function).
- **Suono**, corallo: genera la vibrazione da cui nasce il suono. Il [Cristallo](osc), l'[Orbita](fm), il [Vento](noise), la [Corda](pluck), la [Campana](modal) e il [Tamburo](drum).
- **Timbro**, blu tenue: cambia il colore del suono. Il [Prisma](ladder), la [Lente](svf), la [Brace](sallenkey), la [Canna](comb), l'[Origami](folder), la [Fornace](drive) e il [Mosaico](crusher).
- **Dinamica**, verde acqua: decide quanto e quando il suono si sente. Il [Respiro](env), la [Valvola](vca), il [Fiume](mixer) e la [Diga](compressor).
- **Spazio**, celeste: dà al suono un luogo, con echi e riverberi. La [Valle](delay), la [Grotta](reverb), la [Nebbia](diffuser), lo [Stormo](chorus), l'[Onda](moddelay), il [Miraggio](pitchshift), il [Ventaglio](width) e il [Bilico](panner).
- **Ingressi e uscite**, bianco: collegano la patch a te e alle casse. La [Tastiera](keyboard), il [Crocevia](router), che manda ogni nota alla sua voce, e l'[Altoparlante](output); l'[Oblò](scope) e l'[Arcobaleno](spectrum) ti fanno vedere un segnale.

Il catalogo a sinistra elenca i moduli in questo ordine. Ogni colore ha un solo significato: quello dei cavi dice il segnale ([I segnali](segnali)), l'arancione è solo di LED, manopole e selezione.

## I comportamenti

- **Attivo**: produce qualcosa da solo, senza ricevere nulla. Il Cristallo vibra anche se nessuno gli dà una nota, il Pendolo batte anche se nessuno lo ascolta. Ha il LED sempre acceso.
- **Passivo**: agisce solo su quello che riceve. Il Prisma senza un suono in ingresso tace, il Carillon senza battiti resta fermo.
- **Dal vivo**: lo muovi tu, suonando. È la Tastiera, e il suo LED si accende mentre suoni.

## Suona da sola

Una patch con un modulo attivo della famiglia Tempo, cioè un Pendolo, si muove da sola: appena avvii l'audio parte, senza toccare nulla. Nell'elenco delle patch e delle demo lo dice l'etichetta **suona da sola**; le altre dicono **da suonare** e aspettano le tue note.
