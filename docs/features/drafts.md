# Bozze e gusto (M7 ridotto)

Stato: ondata 1 della [ROADMAP](../ROADMAP.md), codice fatto: G2 (misure nel tempo, in [moments](moments.md) #Misure nel tempo), G3 (brani giudicabili), G4 (bozze con impegni), G5 (vincolo di novità) e M1 (ponte con Motio, dai due lati). Restano G1, i momenti giudicati dall'utente, e la prova del teaser (`experiments/teaser-round/compose.py`). Il perché nel [concept](../concepts/concept-d-musica.html) #Diagnosi e #Il ciclo che manca: il primo brano del teaser di Motio, giudicato "sounds like Claude", aveva campanelli e arpeggi con eco, una palette maggiore e brillante, un riser su ogni taglio, tutto sulla griglia. Si è sbloccato con tre bozze, ognuna impegnata in un genere, e con la scelta dell'utente. È questo il processo che piezo tiene.

Compone un client MCP (Claude Code); piezo salva bozze, impegni, giudizi e misure, e scarta da solo quello che somiglia troppo al già fatto. Un LLM dentro piezo arriva solo quando la pagina dovrà proporre bozze senza un agente collegato ([BACKLOG](../BACKLOG.md) #Creazione con l'LLM).

## Il ciclo

1. L'utente dà un intento: cosa serve (durata, cue di un video, carattere) e cosa evitare.
2. L'agente apre un giro e propone più bozze, ognuna con impegni diversi dichiarati (un genere, un tempo, una palette, una regola), così divergono per costruzione e non per caso.
3. piezo renderizza ogni bozza, ne misura feature, curva per battuta ed embedding, e la confronta con i brani già fatti: sotto la soglia di novità la bozza si scarta da sola, con il motivo.
4. L'utente ascolta le bozze rimaste nella pagina, ne sceglie una e la giudica sul piano (valenza e attivazione, parole). Il giudizio entra nella libreria del gusto, e il render giudicato si conserva.
5. Al giro dopo l'agente legge giudizi e brani passati (`list_songs`, `search_songs`, `list_moments`) prima di proporre.

## Brani giudicabili (G3)

- **Giudizio.** Lo stesso giudizio dei momenti (valenza, attivazione, parole, nota), dato dalla pagina su un render di un brano. Un client MCP lo legge e non lo scrive: è il gesto dell'utente, come per i momenti.
- **Il render giudicato si conserva.** I render dei brani scadono in un giorno; uno giudicato (o scelto in un giro) diventa conservato: la riga e il mix in FLAC e WAV restano accessibili al proprietario finché il brano non si cancella. Le tracce separate e tutti i link pubblici scadono comunque dopo un giorno. Il giudizio vale per l'audio sentito, come per i momenti.
- **Embedding.** Ogni render finito porta l'embedding CLAP del mix, calcolato come quello di un momento (finestre da 10 s mediate). Il brano tiene l'embedding del suo render più recente con la versione da cui viene, così la somiglianza con i brani già fatti regge anche dopo che il render è scaduto.
- **Dove.** `backend/app/songs/taste.py` (giudizi, render conservati, somiglianza), `router.py` (API della pagina, [songs](songs.md) #API della pagina), l'embedding a fine render in `render.py`; `search_songs` e i giudizi in `list_songs` e `get_song` per i client MCP.
- **Una tabella di giudizi sola.** `annotation` giudica un momento o un render di brano (esattamente uno dei due): il gusto dell'utente è uno, e un agente che cerca esempi lo legge in un posto solo, con la stessa forma. Scartata una tabella a parte per i brani, che avrebbe duplicato forma, pulizia delle parole e vincoli.
- **Somiglianza.** Fra audio e audio, non fra testo e audio: la similarità CLAP con un testo dipende molto da come è scritto (lo stesso suono misura 0,13 come "cinematic impact hit" e 0,31 come "crash cymbal and bass drum hit"). La vicinanza a un intento scritto resta un indizio.

## Bozze (G4)

- Un **giro** raccoglie le bozze proposte insieme per lo stesso intento: titolo, intento in parole, vincoli (cosa evitare), cue facoltativi (M1), la bozza scelta.
- Una **bozza** è un brano con il giro a cui appartiene e i suoi impegni, frasi brevi che dicono su cosa si impegna ("filter house a 122 BPM, niente melodia sopra il basso"). Una bozza scelta resta un brano come gli altri; le sorelle restano nel giro.
- Stati: proposta, scartata (con il motivo: dalla novità o dall'agente), scelta. Una bozza scartata si può scegliere lo stesso: l'ultima parola è dell'utente. Scegliere un'altra bozza riporta la precedente a proposta.
- **Limiti.** Al più 8 bozze per giro e 200 giri per utente; impegni e righe da evitare sono frasi di al più 200 caratteri, 8 impegni e 12 righe da evitare; l'intento al più 2000 caratteri.
- **MCP.** `start_round` apre il giro (titolo, intento, cosa evitare, cue facoltativi); `create_song` con `round_id` e `commitments` scrive una bozza; `discard_draft` scarta una bozza con il motivo; `list_rounds` e `get_round` leggono i giri, con lo stato di ogni bozza, le misure del suo ultimo render e i giudizi. Le istruzioni del server chiedono bozze invece di un brano solo quando l'utente chiede musica nuova, e nominano i luoghi comuni da evitare.
- **Pagina.** "Bozze" nel menu principale (una funzione spegnibile) elenca i giri, il più recente prima, con "da scegliere" o "scelta fatta"; `/bozze/<id>` mostra intento, cosa evitare e una scheda per bozza (impegni, stato e motivo, tempo, durata, misure in parole, ascolto del mix). Da "Esporta audio" si avvia anche il render di una bozza ancora senza audio e si scaricano mix, loop e tracce come nella [pagina del brano](songs.md). "Scegli questa bozza" apre il giudizio, e "Salva il giudizio e usa questa bozza" giudica il render ascoltato, lo conserva e segna la scelta. La pagina rilegge il giro ogni 10 secondi, perché l'agente può ancora aggiungere bozze. "Elimina il giro" toglie il giro e le sue bozze, tranne quella scelta, che resta fra i brani.
- **API.** Sotto `/api/rounds` (`backend/app/songs/rounds_router.py`): `GET /api/rounds`, `GET /api/rounds/{id}` (le bozze come i brani di `GET /api/songs`, più impegni, stato e motivo), `POST /api/rounds/{id}/choose` (`song_id`, `render_id` e il giudizio; 422 se vuoto, 404 per un brano fuori dal giro), `DELETE /api/rounds/{id}`. Servizio in `backend/app/songs/drafts.py`, tool in `backend/app/mcp/draft_tools.py`, pagina in `frontend/src/features/drafts/`.

## Novità (G5)

La novità di una bozza è 1 meno la somiglianza più alta fra il suo mix e i brani già fatti: quelli fuori dai giri e le bozze scelte, mai le sorelle del suo giro né le bozze che nessuno ha scelto, sempre fra embedding dello stesso modello. Si misura quando il render della versione più recente finisce (`backend/app/songs/novelty.py`, chiamato da `render.py`), e resta sul brano con il brano più vicino e la versione misurata. Sotto la soglia una bozza ancora proposta si scarta da sola, con il motivo ("somiglia troppo a «Bordone» (somiglianza 0,93)"); senza brani fatti la novità resta vuota.

La soglia è dell'utente: `novelty_threshold` nelle preferenze dell'account (`PUT /api/me/preferences`), 0,12 se non l'ha cambiata. La tara nella pagina del giro ascoltando le bozze scartate; vale per le misure dei render successivi, non riapre né scarta quelle già misurate. `get_round` la riporta, con la novità e il brano più vicino di ogni bozza.

## Ponte con Motio (M1)

Motio esporta i cue di una composizione (fotogrammi, tipo, etichetta, fps, durata) in un formato suo e generico; piezo li prende come intento di un giro, sceglie un tempo che metta gli accenti sul battito, e dopo il render misura gli attacchi del mix contro i cue: per ogni cue di accento l'attacco più vicino e lo scarto in millisecondi. Motio usa il FLAC e ha un test che fallisce se un accento sfora la tolleranza.

- **Il foglio dei cue** (`backend/app/songs/cues.py`): `{fps, frames, cues: [{frame, kind, label}]}`; un fotogramma può cadere a metà (l'accento di un taglio è spesso a metà di una transizione), `kind` è libero e solo `accent` si giudica: tagli e segnaposti si riportano. Al più 200 cue. `start_round` lo tiene con l'intento.
- **Il tempo** (`fit_tempo`, lettura): i cinque tempi che mettono gli accenti più vicini a un battito (o a un ottavo, un sedicesimo con `subdivision`), con la fase della griglia (`phase_beats`: la musica si scrive a fase più k battiti dall'inizio del brano), la distanza dell'accento peggiore e la posizione di ogni accento in battiti. Così l'agente scrive gli accenti come note sulla griglia. La fase serve: un brano conta i battiti da 0, ma gli accenti di un video quasi mai cadono su una griglia che parte da 0 (sul teaser di Motio, senza fase il tempo migliore fra 80 e 135 BPM manca un accento di 211 ms). Con `free_phase` falso la griglia resta sul battito 0.
- **Il controllo** (`cue_check`): per ogni cue l'attacco del mix più vicino (`attack.onset_times_s`, [moments](moments.md) #Misure nel tempo) e lo scarto in ms, positivo se il suono arriva tardi; gli accenti passano se cadono entro mezzo fotogramma. Lo riportano `get_round` per ogni bozza di un giro con i cue e `get_song_render` con `cues` per qualunque brano; la pagina dice per ogni bozza se gli accenti sono presi e di quanto manca il peggiore.
