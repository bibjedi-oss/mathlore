# Russian infrastructure migration (staging only)
Do not merge this branch or switch production until the migration is complete.

Target: Russian VPS, private PostgreSQL 17 + PostgREST, Node.js application, HTTPS reverse proxy. No Postgres or PostgREST port publicly exposed. Supabase JS is retained as an open-source query client only, with a local-only transport; no Supabase cloud calls through that client.

## Database copy
Run the export directly on the destination host, not in GitHub, chat, or a shared local directory. Use a PostgreSQL 17 client, verified TLS to the Supabase session pooler, and a password entered interactively. Keep backup files restricted (umask 077). Use pg_dump --format=custom --schema=public --no-owner --no-acl on the source and pg_restore --single-transaction --no-owner --no-acl to an empty destination database. Inspect schema dependencies first; public tables only are needed for the app. Do not print or commit rows or credentials. Preserve hashes, IDs, foreign keys and constraints. Compare aggregate counts after restoring. Perform final consistent copy during a short write freeze, then validate before changing DNS.

Use migration/db-roles.sql only against the NEW database after restore; set a strong password when prompted. Configure the destination .env with independent POSTGRES_PASSWORD, PGRST_DB_URI for archi_authenticator, and DB_API_JWT_SECRET (32+ random bytes). Configure migration/app.env with newly provisioned application secrets, APP_URL, YANDEX_API_KEY, YANDEX_FOLDER_ID, filter URL and current matching signing keys. No real credentials in this repo. Start DB only initially, restore and configure roles, then start db-api and app. Publish only the HTTPS proxy (80/443), and restrict SSH. Configure backups in Russia and test recovery.

## Remaining before deploying
- Replace Supabase Storage URLs with local assets; copy all nine objects directly to the VPS, verify counts/checksums.
- Bundle browser libraries, update Android server URL and rebuild APK; remove Google Drive link.
- Replace Resend with Russian SMTP, verify the sender domain; disable credentials-in-email and third-party lead flows.
- Configure the new service domain, update Yandex filter allowed origins and report requests, verify all routes.
- Verify model quality/live API, privacy filter, accounts, tutor plans, exercises, 50 concurrent synthetic clients, and external network destinations.
- Cut over DNS/links on REG.RU, then stop old Render/Supabase use only after verification. No old data deletion without explicit approval.
