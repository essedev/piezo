# Database Schema

Bozza: si consolida con la prima migrazione (milestone M4).

## Convenzioni

- PostgreSQL con estensione `pgvector`
- PK: `id` UUID
- Timestamp: `created_at`, `updated_at`, `deleted_at` su tutte le tabelle entità
- Soft delete con `deleted_at`, mai hard delete
- I blocchi DSP non stanno nel database: sono codice in `engine/`, con la loro definizione versionata insieme al motore

## Entità

### patch

Un rack: quali blocchi, come sono collegati, dove stanno le manopole.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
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
| title | TEXT | nullable |

### event

La cronologia di chi ha fatto cosa.

| Campo | Tipo | Note |
|-------|------|------|
| id | UUID | PK |
| session_id | UUID | FK session |
| actor | TEXT | `user` o `llm` |
| action | TEXT | es. `add_module`, `connect`, `set_param`: le operazioni della patch |
| target_type | TEXT | `patch`, `moment`, ... |
| target_id | UUID | |
| payload | JSONB | dettaglio dell'azione |

## Relazioni

- `patch` 1-N `patch` (via `parent_id`): albero delle mutazioni
- `patch` 1-N `moment`
- `moment` 1-N `render` (uno per versione del motore)
- `moment` 1-N `annotation`
- `session` 1-N `event`

## Migrazioni

Arrivano con il backend in `backend/alembic/versions/`.
