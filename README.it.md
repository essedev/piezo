# piezo

[English](README.md) · **Italiano**

Un synth modulare nel browser che il tuo coding agent suona insieme a te. Chiedi a Claude Code la colonna sonora di un video o un loop per un gioco: scrive musica elettronica originale con strumenti veri e propri, lunga quanto dici tu al campione, con i colpi sui tuoi tagli. Tu ascolti, dici cosa cambiare, e cambia solo quello.

![Un brano in piezo: tracce, clip e automazioni lungo le battute](docs/images/song.png)

## Ascolta

Quattro brani che arrivano con piezo, scritti come note per le sue voci e renderizzati dal suo motore. Nessun campione, nessun audio generato.

| Brano | Cos'è |
|-------|-------|
| [First light](https://github.com/essedev/piezo/raw/main/docs/audio/first-light.mp3) | Il teaser di un prodotto in 30 secondi: un drop a 8 s, un respiro a 20 s, l'ultimo colpo a 28 s |
| [Undertow](https://github.com/essedev/piezo/raw/main/docs/audio/undertow.mp3) | 48 secondi di tensione per un trailer, con il silenzio prima del culmine |
| [Second cup](https://github.com/essedev/piezo/raw/main/docs/audio/second-cup.mp3) | Un loop caldo da mettere sotto una voce (suonato due volte: trova la giuntura) |
| [Last bus home](https://github.com/essedev/piezo/raw/main/docs/audio/last-bus-home.mp3) | Un loop synthwave per un gioco (suonato due volte) |

Ognuno è [un file che si legge](patches/songs), fatto di tracce, note e curve. Copiane uno nella tua libreria e smontalo.

## Perché

Un modello che genera audio ti consegna un file finito: se il drop arriva mezzo secondo tardi, tiri di nuovo i dadi. Un programma da studio ti dà il controllo su tutto, e ti chiede di saperlo usare.

piezo sta in mezzo. L'agente scrive una partitura, non un file audio, e un motore la suona:

- **Cade sulle immagini.** Una durata esatta in secondi, un tempo scelto sui tuoi tagli e la misura di quanti millisecondi manca ogni colpo.
- **Si modifica.** "Meno basso", "la campana solo alla fine", "un accordo più scuro a 0:20" cambiano una traccia e lasciano il resto com'era.
- **Si ripete.** Con la stessa versione del motore un brano dà ogni volta gli stessi campioni, e la pagina usa proprio il motore che lo renderizza.
- **L'agente ascolta con i numeri.** Ogni render torna con il volume percepito e l'energia per banda, e con il livello di ogni battuta se chiede il dettaglio: così può correggere un mix spento o tutto bassi prima che tu lo ascolti.
- **Ci puoi mettere le mani.** Ogni voce è una patch: mettila sul canvas, aprila, gira le manopole, sposta i cavi, suonala da una tastiera MIDI.

## Cosa c'è dentro

![Una patch sul canvas: i moduli, i cavi colorati per segnale, il catalogo a sinistra](docs/images/canvas.webp)

- **Un synth modulare**: 50 moduli su un canvas senza bordi, dagli oscillatori ai filtri ladder, fino a riverberi, sequencer e caso. Sotto-patch, scene, più voci insieme.
- **32 voci pronte**: casse, bassi, lead, pad, tasti ed effetti, livellate per stare insieme, ognuna con le poche manopole che contano.
- **Brani**: fino a 16 tracce e 5 minuti, curve di automazione, un limiter e un volume finale da raggiungere. Si esportano in WAV e FLAC, a tracce separate e come loop senza stacco.
- **Bozze**: quando non sai cosa vuoi, l'agente propone da due a quattro direzioni diverse e scegli a orecchio.
- **Un server MCP**: tutto quello che c'è qui sopra, per qualsiasi client che parla MCP su Streamable HTTP con OAuth. Quello che l'agente fa sulla patch aperta compare sul canvas mentre succede, e Cmd/Ctrl+Z lo annulla; un brano può tornare a quello che ha suonato in uno dei suoi render.
- **Lo Studio**: una pagina per ogni modulo e una guida alla sintesi da zero, in inglese e in italiano. L'agente legge le stesse pagine.

## Installazione

Servono Git, [Docker](https://docs.docker.com/get-docker/) con Compose e Chrome.

```bash
git clone https://github.com/essedev/piezo.git && cd piezo
docker compose -f compose.selfhost.yml up -d --wait
```

Il primo avvio scarica le immagini. Se per la tua versione non ci sono le costruisce dai sorgenti: ci vogliono diversi minuti e circa 7 GB di disco.

Apri http://localhost:4696 e crea il tuo account, con una password di almeno 12 caratteri: resta sul tuo computer. Poi collega il tuo agente, qui Claude Code:

```bash
claude mcp add --scope user --transport http piezo http://localhost:4696/mcp
```

Lancia `/mcp` dentro Claude Code, scegli piezo e approva l'accesso nel browser. Impostazioni, aggiornamenti, backup e un dominio tuo sono in [Self-hosting](docs/SELF_HOSTING.md) (in inglese).

## Uso

Chiedi la musica come la chiederesti a una persona:

> Scrivi con piezo la musica per un video di lancio di 24 secondi. Tagli a 6, 14 e 21 secondi, il logo a 21. Minimale e sicura, niente melodia fino al secondo taglio. Renderizzala e dammi il WAV.

Poi ascolta nella pagina e rispondi a parole tue: "la cassa è troppo secca", "più aria nei primi sei secondi". Il brano è anche nella pagina: silenzia una traccia, cambia le note, poi Crea render sotto Esporta audio e scarica il WAV (24 bit), il FLAC o le tracce separate. Suona, nella pagina, è una bozza: il volume finale e il limiter stanno nel render.

Oppure lascia stare l'agente: apri una demo, premi Avvia, stacca un cavo e senti cosa succede. La tastiera del computer suona le note su `A S D F G H J K L`.

## Cosa non è

- Fa musica sintetica e strumentale. Niente voce cantata, niente campioni, niente registrazione audio.
- Non è un programma da studio completo: niente plugin, niente banco di missaggio, un solo tempo per brano.
- Dentro non c'è nessun modello linguistico: chi compone è l'agente che colleghi, e la musica è buona quanto riuscite a farla insieme.
- Vuole Chrome. Safari non ha Web MIDI, e gli altri browser non sono provati.

## Stato

piezo è giovane e lo fa una persona sola, con dei coding agent. Brani e patch portano una versione dello schema, e un aggiornamento li migra. [Roadmap](docs/ROADMAP.md) e [backlog](docs/BACKLOG.md) dicono cosa viene dopo.

## Sviluppo

Il motore audio è C++ e [Faust](https://faust.grame.fr/), compilato in un solo file WebAssembly che la pagina esegue in un AudioWorklet e il backend con wasmtime. La pagina è React e TypeScript, il backend FastAPI su PostgreSQL.

Servono Chrome, Docker, Node 24 o più recente, `pnpm`, `uv`, `faust`, `emscripten`, `cmake` e `clang-format`. Su Mac: `brew install node pnpm uv faust emscripten cmake clang-format`.

```bash
make install
make user-create email=tu@example.com name="Il tuo nome"
make dev      # http://localhost:4690
make check    # formato, lint, tipi, build e test
```

Il primo `make dev` prepara anche il modello CLAP, che trova i suoni da una descrizione: circa 600 MB una volta esportato, di più da scaricare.

- [Architettura](docs/ARCHITECTURE.md), [decisioni](docs/DECISIONS.md) e [schema del database](docs/DATABASE_SCHEMA.md)
- [Convenzioni e glossario](docs/CONVENTIONS.md)
- Come funzionano le cose: [brani](docs/features/songs.md), [server MCP](docs/features/mcp.md), [sessione dal vivo](docs/features/live-session.md), [sotto-patch e voci](docs/features/subpatch.md), [scene](docs/features/scenes.md), [bozze](docs/features/drafts.md), [momenti](docs/features/moments.md)

## Licenza

[MIT](LICENSE), comprese le voci e i brani di esempio. Quello che fai con piezo è tuo.

Il motore è costruito con le [librerie di Faust](https://github.com/grame-cncm/faustlibraries), e la ricerca per descrizione usa [CLAP di LAION](https://huggingface.co/laion/clap-htsat-unfused). Ogni parte scritta da altri tiene la sua licenza, elencata nelle [note sulle terze parti](THIRD_PARTY_NOTICES.md).
