# Local startup and deployment

Follow the [launch runbook](LAUNCH_RUNBOOK.md) for Supabase, GitHub Actions,
Render and Vercel configuration. Local guest planning works with all cloud settings empty.

## Optional Supabase setup

Guest mode, scientific APIs, the calculator and the public Digital Twin work with
all Supabase environment variables empty. The following setup enables real accounts
in a later deployment.

1. Create a Supabase project. Copy its HTTPS project URL and publishable key into the
   matching frontend and backend variables in the two example environment files.
2. From the repository root, authenticate the Supabase CLI, link the project and
   apply the versioned migrations in order. With CLI v3, run `supabase init`
   only if the directory lacks both `supabase/config.jsonc` and
   `supabase/config.toml`. Inspect the dry run before pushing.

   ```powershell
   npx.cmd --yes supabase@3.6.0 login
   npx.cmd --yes supabase@3.6.0 link --project-ref YOUR_PROJECT_REF
   npx.cmd --yes supabase@3.6.0 db push --remote --dry-run --skip-vault
   npx.cmd --yes supabase@3.6.0 db push --remote --skip-vault
   ```

3. Under Auth URL Configuration set the Site URL to the frontend origin, and allow
   `http://127.0.0.1:3000/auth/callback` and
   `http://127.0.0.1:3000/auth/callback?flow=recovery` for local use. Add the exact
   hosted equivalents before deployment. Use the same hostname throughout a sign-in
   flow. Set `NEXT_PUBLIC_SITE_URL` to the canonical origin without a trailing slash
   in hosted environments.
4. Enable email/password and confirmation. Add the verified sender and SMTP
   credentials from Brevo in Supabase Authentication under SMTP Settings.
   Default PKCE redirects require the browser that initiated the flow.
   For token-hash templates send confirmation to
   `/auth/callback?token_hash={{ .TokenHash }}&type=email` and recovery to
   `/auth/callback?token_hash={{ .TokenHash }}&type=recovery` on the app origin.
5. To enable Google, configure OAuth on Google and Supabase, including the Google
   redirect URI supplied by Supabase. Then set `NEXT_PUBLIC_SUPABASE_GOOGLE=true`.
6. Start FastAPI and Next.js with the commands in the README. Verify confirmation,
   sign-in, reset, logout, installation writes, analysis history and preference writes.
   Use two accounts to check that direct API and PostgREST access cannot read or mutate
   another account's records or attach analyses to another account's installation.
7. Public Twin writes are optional. Set `SUPABASE_SECRET_KEY` only on the API
   server to publish curated results. The publishable key may read public snapshots.
   A real project is required to verify migrations, email, OAuth and RLS isolation.

Keep `NOTIFICATIONS_ENABLED=false` until a verified Brevo sender, backend
transactional API key and scheduler are configured. Supabase Auth email
delivery uses the separate SMTP settings in the Supabase dashboard.

Backend validation derives the JWT issuer from `SUPABASE_URL/auth/v1` and uses audience
`authenticated`. Ordinary account requests use the verified user's bearer token.
The server-only key is scoped in the application to automation, publication and account deletion.
Process-local caches and limits apply per API worker. Public mutations and Twin reads
have limits of 45 requests per minute per observed peer and 240 per minute per process.
Requests with bodies are capped at 64 KiB. Use trusted proxy configuration and shared
limits before running multiple public instances. Notification delivery is disabled by default.

See [CLI migrations](https://supabase.com/docs/guides/deployment/database-migrations),
[redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls),
[email templates](https://supabase.com/docs/guides/auth/auth-email-templates),
[SMTP](https://supabase.com/docs/guides/auth/auth-smtp) and
[row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Local development

Run the API and web applications in separate PowerShell terminals. From `services/api`, run `uv sync --locked`, then `uv run --locked uvicorn gridpulse.main:create_app --factory --host 127.0.0.1 --port 8000`. From `apps/web`, run `npm.cmd ci`, then `npm.cmd run dev -- --hostname 127.0.0.1`. The reference dashboard is at http://127.0.0.1:3000/dashboard and API docs are at http://127.0.0.1:8000/docs.

| Variable | Runtime | Default and purpose |
| --- | --- | --- |
| `GRIDPULSE_CORS_ORIGINS` | API | JSON array or comma-separated list of exact web origins without a trailing slash. For one frontend, paste its URL directly into Render's **Value** field. Local defaults are `http://localhost:3000` and `http://127.0.0.1:3000`. |
| `GRIDPULSE_LOG_LEVEL` | API | `INFO`. Application logger threshold, with `DEBUG`, `WARNING` and `ERROR` also accepted. |
| `NEXT_PUBLIC_API_BASE_URL` | Web | `http://127.0.0.1:8000`. Public absolute API origin, inlined at frontend build time. |

No environment variable or external credential is required locally. Use `services/api/.env` and `apps/web/.env.local` for overrides. If you change the web origin, update the allowed API origins to match.

## Planned hosting

- Deploy `apps/web` on Vercel and set the public Render API origin before building. Vercel Hobby is intended for personal, non-commercial use and has plan limits. [Vercel Hobby plan](https://vercel.com/docs/plans/hobby).
- Deploy `services/api` on a Render Python web service. Use a locked uv install and bind Uvicorn to `0.0.0.0` on Render's assigned port. Keep the web-origin allowlist narrow and check `/health`. Free instances have operational limitations, including idle spin-down. [Render free services](https://render.com/docs/free).
- Plan for Supabase Auth and Postgres with row-level security and reviewed migrations. Store provider credentials on the backend.
- Configure Brevo and the scheduler using the launch runbook. Validate the
  weather API terms, email quotas and user opt-in before enabling daily plans.
  [Open-Meteo terms](https://open-meteo.com/en/terms).

Revalidate free-tier hosting limits and API access terms before any deployment. The local demo does not require Docker or cloud accounts.
