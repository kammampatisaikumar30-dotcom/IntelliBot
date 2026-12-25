# Deployment and operations

No hosting resources are provisioned by local setup. Review costs and secure deployment approval first. The example Render blueprint and Vercel configuration have not been exercised in cloud environments.

## Backend and database

1. Provision dedicated managed PostgreSQL and Redis services. Require TLS and provider certificate verification where supported. Use a postgresql:// or postgresql+psycopg:// connection string with percent-encoded credentials. Restrict network access and separate migration and runtime roles where possible. Back up and test restoration before upgrading.
2. Use the repository root on Render with render.yaml. Set APP_ENV=production, APP_URL to the exact final HTTPS frontend origin, DATABASE_URL, REDIS_URL, SECRET_KEY (at least 32 random characters), SMTP_HOST, SMTP_FROM, SMTP_USER, SMTP_PASSWORD and the selected AI variables. SMTP uses STARTTLS on port 587 by default. Supply SMTP_PORT for another STARTTLS port. Set either GEMINI_API_KEY or OPENAI_API_KEY and choose AI_PROVIDER and AI_MODEL accordingly. Never copy development secrets.
3. Install with `pip install -r backend/requirements.lock`. From backend run `python -m flask db upgrade` once per release. Use a pre-deploy job or an authorized release shell if pre-deploy hooks are unavailable. Check `python -m flask db current` and `python -m flask db check`.
4. From backend start `gunicorn --bind 0.0.0.0:$PORT --workers 2 --threads 4 --timeout 180 'app:create_app()'` on Linux. Set health checks to /api/health. Monitor latency, database pool use, 429 responses, provider failures and memory. Avoid URL query logs containing user searches, request bodies, tokens and headers.
5. Set TRUSTED_PROXY_HOPS only after confirming the exact number of trusted proxies sanitizing X-Forwarded-For and restricting direct connections. The default uses the immediate peer IP, which can cause shared rate limits behind a gateway. Enforce per-client limits at the trusted edge as well.

## Frontend

Use frontend as the Vercel root. Replace the placeholder HTTPS backend origin in vercel.json. Install with npm ci and build with npm run build. Publish dist. Route /api through the same origin, preserving Origin, Cookie, Set-Cookie and X-IntelliBot. Disable caching and buffering for the API. Check platform timeouts and request size limits before promising 10 MiB uploads. Test /c/1 reloads, HTTPS cookies, redirects, verification, password reset, streamed chunks and sign-out on staging.

## Security checklist

- Keep .env, .local, database dumps and mailbox files outside source control and static roots. Rotate any exposed credentials.
- Enforce HTTPS and HSTS on the public edge. Keep the API same-origin. Do not permit arbitrary origins or trust unvalidated proxy headers.
- Validate SMTP delivery, provider data handling, user consent and billing limits. Verify browser voice privacy before enabling on shared devices.
- Limit CPU, memory and runtime for untrusted parsers. Current extraction runs in the web worker. Isolate it in a constrained worker for public high-volume uploads. Apply abuse controls and storage quotas. Monitor dependency advisories.
- Run the documented tests and a staging cross-account check. Schedule encrypted backups, restore drills and retention cleanup.

## Troubleshooting

- **403 on writes** — Use http://localhost:5173 locally, keep APP_URL consistent and preserve the custom request header. A correct password also requires a verified account.
- **Missing email** — With no SMTP, open the latest .local/mail.txt link privately. Expired links require another registration or recovery request. Check SMTP authentication and STARTTLS in production.
- **Provider error** — Check the active provider, key, model ID, HTTPS base URL, quota and outbound connectivity. Restart after environment changes. Never paste keys into chat.
- **Database unavailable** — Run the database script from the root, inspect .local/pg.log and check port 55439. Use the same Windows user that owns the cluster. Preserve .env. Avoid reinitializing an existing cluster.
- **Upload rejected** — Check the file and extracted size limits in API.md. Use a searchable PDF or UTF-8 text. OCR is not bundled.
- **Port occupied** — Check the existing health endpoint before launching another copy. If ports change, update the Vite proxy and APP_URL together.
