# Arcobaleno
spettro

Un prisma apre la luce bianca nei suoi colori. L'Arcobaleno fa lo stesso con il suono: lo apre nelle sue frequenze, dai bassi a sinistra agli acuti a destra, e ti fa vedere quanto è forte ognuna.

## Come funziona

Ogni suono è fatto di tante frequenze insieme: una nota del [Cristallo](osc) ha la sua fondamentale e sopra di lei gli armonici, il rumore del [Vento](noise) le ha tutte. L'Arcobaleno ascolta l'ultimo ventesimo di secondo circa, lo scompone con la trasformata di Fourier (in gergo FFT) e disegna 128 bande da 20 Hz a 20 kHz, in decibel: in alto c'è 0 dB, il livello di una sinusoide al massimo. Le bande sono distribuite per ottave, come le note sulla tastiera. Non cambia niente nel suono, e se riceve più voci le somma.

## Controlli

- **Morbidezza**: quanto le barre restano ferme. A zero seguono ogni istante e saltano; alta, si muovono piano e mostrano il carattere medio del suono.

## Prese

- **Ingresso**: il suono da guardare.

## Da provare

- Il [Cristallo](osc) con Forma a zero: vedi la fila degli armonici, sempre più bassi verso destra.
- Il Cristallo nel [Prisma](ladder) e il Prisma qui: muovendo il Taglio vedi gli armonici sparire oltre la frequenza scelta.
- Il [Vento](noise) passando da bianco a rosa a marrone: lo spettro si inclina sempre di più verso i bassi.
