# Origami
wavefolder

Un foglio di carta piegato su sé stesso diventa una gru. L'Origami fa lo stesso con l'onda del suono: quando sale troppo, invece di tagliarla la piega indietro, e ogni piega aggiunge armonici nuovi. È il timbro della sintesi "west coast", vetroso e cangiante.

## Come funziona

Finché l'onda resta piccola passa quasi com'è. Quando supera il bordo, la parte in eccesso torna indietro, come un foglio che sbatte contro un muro; se la spingi ancora di più, si piega di nuovo dall'altra parte, e così via. Le Pieghe dicono quanto forte l'onda viene spinta contro il bordo: più pieghe, più armonici acuti, e il suono passa da morbido a metallico a vocale. Se muovi le Pieghe mentre suona il timbro cambia in continuo, come un filtro che si apre ma con un colore tutto suo. Le pieghe creano armonici molto acuti, che il campionamento digitale non riesce a tenere e ripiega in frequenze stonate (l'aliasing). Per limitarlo l'Origami non piega un punto solo dell'onda, ma fa la media della piega fra un campione e il successivo: gli armonici troppo acuti si smorzano prima di ripiegarsi. In gergo è l'antialiasing ad antiderivata, ADAA. In cambio gli acuti estremi si ammorbidiscono appena.

## Controlli

- **Pieghe**: quanto forte l'onda viene spinta contro il bordo. A 1 è appena arrotondata, verso 12 si piega molte volte.
- **Simmetria**: sposta l'onda verso un lato prima di piegarla, così le due metà si piegano in modo diverso e il suono diventa più nasale e ruvido. A zero le pieghe sono uguali sopra e sotto.
- **Mix**: quanto suono piegato rispetto a quello che entra. A zero passa solo l'originale, a uno solo il piegato.
- **Livello**: il volume in uscita.

## Prese

- **Ingresso**: il suono da piegare. Le onde lisce, come quelle di una [Lente](svf) in passa-basso, danno le pieghe più belle.
- **Uscita**: il suono piegato.

## Da provare

- Un [Cristallo](osc) nella [Lente](svf) con il taglio basso, il Passa-basso nell'Origami: l'onda quasi liscia si piega in un suono di campana di vetro.
- Una [Marea](lfo) lenta sulle Pieghe: il timbro respira da morbido a tagliente senza nessun filtro.
- Il [Respiro](env) sulle Pieghe e una [Valvola](vca) dopo: ogni nota parte piena di armonici e si addolcisce mentre si spegne, come una corda pizzicata.
