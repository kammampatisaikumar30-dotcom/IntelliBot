# IntelliBot HTTP API

Base URL is http://localhost:5000/api. Use the frontend origin and relative /api paths from a browser. Every write requires X-IntelliBot: 1. Requests with an Origin must match APP_URL. Send JSON objects unless specified. Keep the sid cookie in a cookie jar. HTTPS and secure cookies are mandatory in production. No cross-origin browser access is granted.

Errors have the shape {"error":"description"}. Invalid input returns 400, unauthenticated requests 401, forbidden writes 403, missing or foreign resources 404, stale regeneration 409, oversized uploads 413, unsupported content type 415, unreadable files 422, rate limits 429 and provider errors 502 for synchronous requests. Stream errors arrive in-band. General limit is 120 requests per minute per client IP, with separate limits on selected endpoints.

## Account

- POST /auth/register accepts name (1–80), email and password (10–128). Verification and recovery links expire after 30 minutes. Successful registration returns 201 and verification instructions. Duplicate addresses return 409. POST /auth/resend-verification accepts email and sends another link for an unverified account. When SMTP is absent in development, links go to .local/mail.txt.
- POST /auth/verify accepts token and original password. POST /auth/login accepts email and password. Returns name, email and a seven-day HttpOnly cookie.
- GET /auth/session returns the signed-in profile or null for guests. Protected endpoints still return 401 when signed out.
- POST /auth/refresh rotates the current valid session. POST /auth/logout revokes it. Send {}.
- POST /auth/forgot-password accepts email. POST /auth/reset-password accepts token and password and revokes all sessions.
- GET /users/me returns name and email. PATCH /users/me accepts name. GET or PATCH /users/settings reads or changes theme (light or dark).

## Conversations

- POST /conversations accepts {} or {"title":"Research"} and returns a new object with id, title, updated, pinned and archived. Returns 201.
- GET /conversations?q=topic&archive=0&page=1 searches titles and message bodies. Set archive=1 for archived conversations. Pages contain 40 objects, pinned first.
- GET /conversations/{id}?page=1 includes messages in chronological order within each page of 100, newest page first. Each message includes id, role, content and created.
- PATCH /conversations/{id} accepts title (1–120), archived or pinned (boolean). DELETE removes the conversation and dependent rows.
- POST /chat or /chat/stream accepts {"conversation":1,"message":"What changed?","regenerate":false}. Limit 8000 characters. For regeneration send the last user question unchanged. A completed answer replaces the latest assistant turn. Synchronous response is {"answer":"..."}. The streaming protocol is UTF-8 application/x-ndjson. Each line is one object with delta (text), done (true after commit) or error (description). Discard partial output on error or early EOF. Reload history before retrying an ambiguous disconnect.

## Documents

- POST /documents/upload uses multipart/form-data with conversation (integer) and file. Returns 201 with id, name, size in bytes and conversation. Limit 10 MiB per file and five files per conversation. Text PDF up to 150 pages, DOCX or UTF-8 TXT. Extraction up to 400 overlapping chunks. Encrypted PDFs, empty files and scans without text are unsupported.
- GET /documents?conversation=1&page=1 lists up to 40 owned documents. Omit conversation for all. GET /documents/{id} returns metadata. DELETE /documents/{id} removes stored text and vectors. Existing messages remain.
- POST /documents/{id}/ask accepts {"message":"Which date is listed?"}. Retrieves excerpts from this file and saves the exchange in its parent conversation. Prior message history still applies. Use a dedicated conversation for strict topic separation.

GET /health checks database connectivity. GET /docs returns this guide and the live route list.
