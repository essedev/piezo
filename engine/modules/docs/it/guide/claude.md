# Lavorare con Claude
costruire suoni insieme a un LLM

piezo è fatto per essere suonato anche da un LLM come Claude. Claude lavora sulla stessa patch che hai aperta: ogni sua modifica compare sul canvas e si sente subito, come se l'avessi fatta tu.

## Come si collega

Claude parla con piezo attraverso MCP, un protocollo con cui un assistente usa strumenti esterni. In Claude Code si aggiunge piezo come server MCP con l'indirizzo di questa pagina seguito da `/mcp`; al primo collegamento si apre una pagina di piezo che chiede il tuo consenso. Nel menu Connessioni, **Client collegati** elenca chi ha accesso e ti permette di revocarlo.

## Cosa può fare

- Leggere la patch, il catalogo dei moduli e le pagine di Studio, le stesse che leggi tu.
- Aggiungere e togliere moduli, collegare e scollegare cavi, girare le manopole, disporre i moduli.
- Elencare le tue patch e le demo, aprirne una, salvare quando glielo chiedi.
- Comporre brani a più tracce, o proporne più versioni che poi scegli tu fra le **Bozze**.
- Controllare la patch senza ascoltarla, per trovare quello che la terrebbe in silenzio.
- Renderizzare la patch con lo stesso motore del browser e misurarla: volume, brillantezza, ruvidità, attacco, altezza, tonalità, tempo.
- Leggere i tuoi momenti salvati e i giudizi che gli hai dato, per capire cosa senti tu in un suono.
- Sapere se l'audio è acceso e quali note tieni premute, e suonare una nota di prova sulla Tastiera.

Claude non ascolta come te: l'audio suona solo nel tuo browser, e lui conosce il suono soltanto attraverso le misure del render. Dopo una modifica ti chiede cosa senti, e il tuo orecchio decide. Salvare un momento e giudicarlo resta un gesto tuo: Claude li legge, non li crea.

## La nota sulle modifiche

Ogni modifica di Claude compare in basso con il nome del client, cosa ha fatto e una frase breve sul perché, per esempio "Claude Code ha aggiunto Cristallo". Così sai cosa è cambiato anche senza leggere la conversazione.

## Annullare

Finché la sua modifica è l'ultima, l'avviso ha **Annulla**. Altrimenti c'è ⌘Z: la pila delle modifiche è una sola, condivisa fra te e Claude, e Annulla toglie l'ultima modifica chiunque l'abbia fatta. Anche Claude può annullare, ma è tenuto a non toccare il tuo lavoro se non glielo chiedi. Vedi anche [Patch e documenti](patch-documenti).
