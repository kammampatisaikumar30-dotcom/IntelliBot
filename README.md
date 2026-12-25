# IntelliBot

Think smarter. Ask anything. Get intelligent answers.

A React chat workspace backed by Flask and PostgreSQL. The welcome screen accepts drafts. Sign in to send messages, upload files or manage history. The server never substitutes generated examples for a missing model.

## Start on this Windows machine

The project already contains a virtual environment, installed Node packages, a local PostgreSQL cluster and a private .env. Open two PowerShell windows in the repository root. Skip startup if the services are already running.

~~~powershell
# From the repository root
backend\.venv\Scripts\python.exe scripts\database.py
Set-Location backend
.\.venv\Scripts\python.exe -m flask db upgrade
.\.venv\Scripts\python.exe -m waitress --listen=127.0.0.1:5000 --call app:create_app
~~~

~~~powershell
Set-Location frontend
npm.cmd run dev
~~~

Open [IntelliBot](http://localhost:5173), [API guide](http://localhost:5000/api/docs) or [database health](http://localhost:5000/api/health). Use localhost in the browser. APP_URL is checked on writes.

Choose **Sign in → Create account**. Without SMTP the latest private link is saved in .local/mail.txt. From the project root, open it locally without printing the token.

~~~powershell
$link = (Get-Content -Raw .local\mail.txt).Trim()
if ($link -match '^http://localhost:5173/#(verify|reset)/[A-Za-z0-9_.-]+$') { Start-Process $link }
~~~

Enter the registration password to verify, then sign in. Successful login opens /dashboard. If you registered earlier, use Sign in / Resend verification to get a fresh link. If you forgot the original password, choose Forgot password? instead. Duplicate registration returns a conflict and leaves the original credentials intact. Recovery uses the same mailbox. Links expire in 30 minutes. Anyone with access to this directory can read the mailbox. Use this fallback only on a private development machine.

Stop the app servers with Ctrl+C in their terminals. To stop PostgreSQL cleanly from the root run `backend\.venv\Scripts\python.exe scripts\database.py stop`. Keep .env and .local together and private. Do not remove the data directory or lock files.

## Fresh installation

Tested with Windows x64, Python 3.14.3, Node 24.16.0 and npm 11.13.0. From a clean copy of this project on Windows, with Python and Node on PATH, run the following before the startup commands.

~~~powershell
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.lock
npm.cmd ci --prefix infrastructure --ignore-scripts
npm.cmd ci --prefix frontend
Set-Location frontend
npx.cmd playwright install chromium --only-shell
Set-Location ..
~~~

The Windows bootstrap uses the pinned @embedded-postgres/windows-x64 distribution. It initializes a private SCRAM-protected PostgreSQL 19 cluster under .local/data on 127.0.0.1 port 55439. It generates .env only when absent. Do not copy .env.example over this file. For an existing PostgreSQL server, skip the bootstrap, use an empty dedicated database, set DATABASE_URL and SECRET_KEY in .env, and run the migrations. The development bootstrap role owns the cluster. Use separate restricted runtime credentials in production.

## Configure AI

Edit the root .env in a local editor and preserve the generated entries. Choose one provider, set an accessible model ID and restart the Python process. Check the model and quota against your own provider account. These sample IDs were not validated against a live account.

~~~dotenv
AI_PROVIDER=gemini
GEMINI_API_KEY=replace_locally
AI_MODEL=gemini-2.5-flash
~~~

For an OpenAI-compatible HTTPS chat completions endpoint use the following instead.

~~~dotenv
AI_PROVIDER=openai
OPENAI_API_KEY=replace_locally
OPENAI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
~~~

Never put secrets in frontend files or VITE variables. SYSTEM_PROMPT can override the base assistant instructions. Missing keys produce a visible error. Only selected excerpts, recent chat context and the user request go to the model. Browser speech recognition may use the browser vendor's servers.

## Testing

Start both servers for Playwright. Use a dedicated development mailbox and database with no SMTP configured. The opt-in browser scenario creates randomly named test users and a small conversation with a text attachment and replaces the latest local verification link. It intercepts a failed AI request and incurs no model charges. The PostgreSQL suite creates unique schemas inside transactions and rolls back the test data. Never target production.

~~~powershell
Set-Location backend
$py = '.\.venv\Scripts\python.exe'
& $py -m pip check
& $py -m ruff check app tests
& $py -m flask db check
& $py -m pytest -q
$env:PG_TEST='1'
& $py -m pytest -q
Remove-Item Env:PG_TEST
Set-Location ..\frontend
npm.cmd run lint
npm.cmd test
npm.cmd run build
$env:LOCAL_MAIL_TEST='1'
npm.cmd run e2e
Remove-Item Env:LOCAL_MAIL_TEST
~~~

Pytest covers authentication, permissions, chat state, streaming, provider adapters, files, retrieval and isolation with deterministic provider fixtures. Vitest covers the browser stream parser. Playwright exercises Chromium at mobile and desktop sizes. The build runs TypeScript and writes frontend/dist.

For an optional live check after setting a key, ask for a short answer, follow up, refresh, then upload a text PDF with a unique phrase. Ask for the phrase and a page citation. Verify it against the source. Real requests may consume paid quota.

## Reference

- [Architecture and database](docs/ARCHITECTURE.md)
- [Endpoint reference](docs/API.md)
- [Deployment, security and troubleshooting](docs/OPERATIONS.md)
- Dependency manifests and locks are in backend, frontend and infrastructure. The initial migration is backend/migrations/versions/4b601a0e5ed9_initial.py.
