# Database Schema

Bozza: si consolida con la prima migrazione (milestone M3). Ogni entità dell'utente porta `user_id`: oggi l'utente è uno, ma il modello è già per più utenti.

## Convenzioni

- PostgreSQL con estensione `pgvector`
- PK: `id` UUID
- Timestamp: `created_at`, `updated_at`, `deleted_at` su tutte le tabelle entità
- Soft delete con `deleted_at`, mai hard delete
- I blocchi DSP non stanno nel database: sono codice in `engine/`, con la loro definizione versionata insieme al motore
- Segreti mai in chiaro: password con hash argon2, codici e token OAuth salvati come hash
- Accessi che scadono o si revocano usano `expires_at` e `revoked_at`, non il soft delete

## Entità

### user

Chi usa piezo. La registrazione è chiusa: gli account si creano con un comando.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| email | TEXT | unica, in minuscolo |
| password_hash | TEXT | argon2 |
| display_name | TEXT | |

### live_patch

La patch dal vivo di un utente, quella che pagina e client MCP modificano insieme. Il backend ne è il padrone.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user, unica: una patch dal vivo per utente |
| patch | JSONB | la patch completa, suono e layout |
| version | INT | cresce di uno a ogni modifica; serve a riallineare i client |

### patch_change

La cronologia della patch dal vivo: ogni gruppo di operazioni con il suo inverso e il suo autore. Annulla e ripeti sono a loro volta modifiche, che indicano quale modifica annullano o ripetono.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| live_patch_id | UUID | FK live_patch |
| version | INT | la versione della patch dopo questa modifica |
| actor | TEXT | `user` o `llm` |
| oauth_client_id | UUID | FK oauth_client, nullable: il client MCP che l'ha fatta |
| ops | JSONB | le operazioni applicate |
| inverse | JSONB | le operazioni che la annullano |
| undoes | UUID | FK patch_change, nullable: la modifica che questa annulla |
| redoes | UUID | FK patch_change, nullable: la modifica che questa ripete |

### oauth_client

Un client MCP che ha chiesto accesso: identificato dall'URL del suo Client ID Metadata Document, o registrato dinamicamente.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| client_id | TEXT | unico: l'URL del metadata document o l'id assegnato |
| registration | TEXT | `metadata_document` o `dynamic` |
| metadata | JSONB | nome, redirect URI, logo; per i metadata document, l'ultima copia letta |

### oauth_grant

Il consenso di un utente a un client, con i permessi concessi. Revocarlo invalida tutti i token del client per quell'utente.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| oauth_client_id | UUID | FK oauth_client |
| scopes | TEXT[] | `patch:read`, `patch:write` |
| revoked_at | TIMESTAMPTZ | nullable |

### oauth_token

Codici di autorizzazione, access token e refresh token, salvati come hash.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| grant_id | UUID | FK oauth_grant |
| kind | TEXT | `code`, `access` o `refresh` |
| token_hash | TEXT | unico |
| resource | TEXT | la risorsa per cui vale (RFC 8707): l'URL canonico del server MCP |
| code_challenge | TEXT | nullable, solo per `code`: PKCE S256 |
| redirect_uri | TEXT | nullable, solo per `code` |
| expires_at | TIMESTAMPTZ | |
| used_at | TIMESTAMPTZ | nullable: un codice vale una volta, un refresh token ruota |
| revoked_at | TIMESTAMPTZ | nullable |

### patch

Una patch salvata nella libreria dell'utente, comprese le copie fatte prima di caricare un modello ("Le mie patch", oggi nel browser).

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| name | TEXT | |
| graph | JSONB | la patch JSON, contratto condiviso con motore, UI e LLM |
| schema_version | INT | versione del formato di `graph` |
| parent_id | UUID | FK patch, nullable: la patch da cui deriva (albero genealogico) |
| origin | TEXT | `user` o `llm`: chi l'ha proposta |

### moment

L'unità che si ascolta, si renderizza e si etichetta: una patch suonata con una sequenza.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| patch_id | UUID | FK patch |
| sequence | JSONB | note, accordi, pattern |
| tempo_bpm | REAL | nullable |
| duration_s | REAL | |

### render

L'audio prodotto dal motore per un momento, con le sue misure.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| moment_id | UUID | FK moment |
| engine_version | TEXT | il render vale per una versione del motore |
| audio_path | TEXT | file su disco o object storage |
| features | JSONB | brillantezza, ruvidità, attacco, registro, modo, tempo |
| embedding | VECTOR | CLAP; la dimensione dipende dal modello scelto |

### annotation

Il giudizio dell'utente su un momento.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| moment_id | UUID | FK moment |
| valence | REAL | da -1 (spiacevole, triste) a 1 (piacevole) |
| arousal | REAL | da -1 (calmo) a 1 (agitato) |
| words | TEXT[] | parole libere |
| note | TEXT | nullable |

### session

Una sessione di lavoro con l'LLM.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| user_id | UUID | FK user |
| title | TEXT | nullable |

### event

Quello che succede in una sessione con l'LLM fuori dalla patch dal vivo, che ha la sua cronologia in `patch_change`: render, etichette, proposte.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| session_id | UUID | FK session |
| actor | TEXT | `user` o `llm` |
| action | TEXT | es. `render`, `annotate`, `save_patch` |
| target_type | TEXT | `patch`, `moment`, ... |
| target_id | UUID | |
| payload | JSONB | dettaglio dell'azione |

## Relazioni

- `user` 1-1 `live_patch`, `live_patch` 1-N `patch_change`
- `user` 1-N `oauth_grant`, `oauth_client` 1-N `oauth_grant`, `oauth_grant` 1-N `oauth_token`
- `user` 1-N `patch`, `user` 1-N `session`
- `patch` 1-N `patch` (via `parent_id`): albero delle mutazioni
- `patch` 1-N `moment`
- `moment` 1-N `render` (uno per versione del motore)
- `moment` 1-N `annotation`
- `session` 1-N `event`

## Migrazioni

Arrivano con il backend in `backend/alembic/versions/`.
