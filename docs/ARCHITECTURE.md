# Architecture and storage

The browser uses React Router for conversation URLs, TanStack Query for server data, Tailwind and shadcn/ui with a customized Radix button and registry spinner, Lucide, Framer Motion and Sonner. Account.tsx owns account dialogs. main.tsx coordinates the sidebar, settings, composer and message list. api.ts handles JSON and streamed NDJSON. Answer.tsx loads Markdown and highlighting on demand. Raw HTML and remote Markdown images are disabled. Vite proxies /api to Waitress. A same-origin production proxy serves the same interface.

Flask's application factory registers auth, chat and document blueprints, validates configuration, applies cookie and origin checks and emits sanitized errors. provider.py translates common messages to Gemini SSE or an OpenAI-compatible chat completions stream. Chat reads the last 16 messages, limits each historical entry to 4000 characters and adds up to six document excerpts. A completed turn is saved in a single transaction after locking the conversation and checking the latest message. Regeneration replaces the last assistant row. Aborting the browser stream stops local display. An upstream request can still complete or be billed if a proxy buffers the connection.

## Relational model

All eight tables have an integer primary key and creation and update timestamps. Foreign keys are indexed and cascade on deletion. See app/models.py and the versioned migration for exact constraints.

| Table | Purpose and relationships |
| --- | --- |
| user | Unique normalized email, name, password hash, verification status and token version |
| user_settings | Unique owner references user, stores theme |
| session | User owner, unique digest of random session token and Unix expiration |
| conversation | User owner, title, pin and archive flags |
| message | Conversation, role and text, ordered by ID |
| document | Conversation, original filename and byte count |
| document_chunk | Document, extracted text and optional PDF page |
| embedding | Unique chunk and sparse vector in JSON |

Conversation ownership determines access to messages, documents and vectors. File bytes are parsed in memory and discarded. PDF pages remain separate. Chunks span 1200 characters with 200 characters of overlap. Lowercased token counts normalized to unit length form sparse lexical embeddings. The server ranks authorized vectors by cosine similarity in Python. This supports word overlap and favors earlier chunks on ties. It can miss paraphrases or information scattered across long files. For larger deployments, benchmark dense embeddings and pgvector indexing with owner filters. Citation accuracy depends on the configured model.

## Data boundaries

The database contains readable chat and extracted document text. Use encrypted disks, backups, access controls and retention rules. Removal of a document does not remove previous assistant quotations. Delete the conversation to remove all its stored child rows. The production operator must set backup retention and periodically purge expired sessions. There are no public sharing links or privileged admin routes.
