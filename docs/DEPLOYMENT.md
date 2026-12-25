# Local startup and deployment

## Open-Meteo forecasts

The API shares up to 32 forecasts per process. A matching Karachi date, location,
tilt and azimuth can reuse a forecast for 30 minutes by default
(`GRIDPULSE_WEATHER_CACHE_SECONDS`). Explicit refresh waits at least a minute
between successful fetches. A successful fetch is `live`, a fresh reuse is
`cached`, and fallback after a failed or blocked update is `stale` only while
the original retrieval is less than six hours old. Sample solar is `synthetic`
and bypasses Open-Meteo. The public twin retains its separate fallback policy.

A 429 pauses all keys for at least a minute. A 503 with a valid Retry-After
also pauses requests immediately. Both delay seconds and HTTP dates apply.
Transient failures without a provider deadline get at most three five-second
attempts with jittered exponential backoff. Exhausted 503s pause the provider.
Other failures pause the matching key for a minute.

Memory is the default. For a single API process with reusable local storage,
set `GRIDPULSE_WEATHER_CACHE_DIR` to a private writable directory outside
version control. The API atomically replaces `open-meteo-v1.json` there after
successful fetches and provider pauses. The snapshot stores hashed request
keys, normalized hourly weather, original retrieval times and the provider
retry deadline. Restrict directory access to the API. Expired entries are
skipped on restore and dropped on the next write. Stop the process and remove
the snapshot to clear it. Per-key failures and in-flight requests are local
to the process. Each worker needs its own directory.

A restart with the same files can avoid repeated calls during an outage.
The free Render configuration uses ephemeral storage and can start cold after
replacement. A shared durable cache would require storage and coordination
across workers. The existing single-process preview can use the memory default.

## Solar Investment Planner

The web application uses the existing public API origin. The API ships the
computed public benchmark with its Python package. Investment requests share
the existing analysis semaphore. Keep one analysis slot on constrained hosting.
The planner uses at most four quotes, three sensitivity cases, and four
weighted periods of three days with physically constrained rule-based dispatch.
The web request deadline is 24 seconds. Full-year MILP and forecast acquisition
are offline commands.

Set `GRIDPULSE_HISTORY_CACHE` to an operator-provisioned directory containing
`karachi-era5-2024-01-01-2024-12-31.json` to enable the ERA5 option on the API.
The application does not fetch raw archives during consumer requests. If an
ephemeral free-host filesystem does not have the cache, the UI offers explicitly
illustrative solar while the computed historical benchmark stays available.
Review archive-use terms and attribution before any public rollout. No
Supabase migration, new web variable or Gemini credential is needed for
deterministic analysis. [Reproduction and assumptions](HISTORICAL_INVESTMENT.md).

SmartScan needs no new credentials. Web builds must run the npm build script
to prepare same-origin worker assets. Apply the forward electricity-bill
migration to staging before verifying account storage. Guest bill storage
uses the browser. See [SmartScan release checks](SMARTSCAN.md#release-checks).

Follow the [launch runbook](LAUNCH_RUNBOOK.md) for Supabase, GitHub Actions,
Render and Vercel configuration. Local guest planning works with all cloud settings empty.

## Optional AI Copilot

Keep the API disabled until deliberately configured. The frontend needs no
new environment variables. Use one FastAPI worker for the bounded in-memory
conversation handles. Existing CORS, API origin and Supabase settings apply.

| Backend variable | Default | Purpose |
| --- | --- | --- |
| `COPILOT_ENABLED` | false | Enable local reference turns |
| `COPILOT_PRIVATE_CONTEXT_ENABLED` | false | Opt in to verified, owner-only local calculations |
| `GUIDE_GEMINI_ENABLED` | false | Allow eligible signed-in evaluators to opt into ordering reviewed Guide notes |
| `GEMINI_API_KEY` | empty | API process secret for professional testing |
| `GEMINI_MODEL` | gemini-3.1-flash-lite | Only reviewed identifier accepted |
| `COPILOT_EVALUATORS` | empty | Comma-separated UUIDs of individually vetted Supabase evaluators |
| `COPILOT_MAX_TOOL_CALLS` | 6 | Approved functions per turn |
| `COPILOT_MAX_MODEL_CALLS` | 4 | Model requests per turn |
| `COPILOT_MAX_SOLVER_RUNS` | 3 | Full dispatch runs per turn |
| `COPILOT_REQUEST_TIMEOUT_SECONDS` | 35 | Investigation deadline |
| `COPILOT_DAILY_USER_LIMIT` | 10 | Gemini attempts per evaluator per Karachi day |
| `COPILOT_DAILY_GLOBAL_LIMIT` | 40 | Gemini attempts across all evaluators per Karachi day |

1. Install with `uv sync --locked` on Python 3.12. Reference-only local testing
   requires only the enable flag. Check `GET /api/v1/copilot/capabilities`.
2. For confirmations or AI evaluation, first review and apply migrations through
   `20261213000100_gridpulse_copilot.sql`. Configure verified Supabase accounts
   and the backend-only `SUPABASE_SECRET_KEY`. Verify isolation with two staging
   accounts. Test stale changes and confirmation retries before launch.
3. Keep Gemini evaluation separate from general consumer access. Review
   [Google's terms](https://ai.google.dev/gemini-api/terms) and
   [supported regions](https://ai.google.dev/gemini-api/docs/available-regions).
   Restrict the evaluation environment and allowlist to verified professional
   users aged 18+ in Pakistan. Do not offer it on a service likely to be accessed
   by minors. An in-app declaration alone cannot establish eligibility. Free
   processing is excluded for the EEA, Switzerland and UK. Google may use
   submissions for product improvement. Use fictional examples only.
4. Verify [pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite),
   [function calling](https://ai.google.dev/gemini-api/docs/function-calling) and
   [retirement dates](https://ai.google.dev/gemini-api/docs/deprecations) before use.
   Google lists May 7, 2027 for this model's shutdown. Revalidate before then.
   Use a restricted key on a free project with billing disabled. Rotate any
   disclosed key. Never use browser variables or log provider requests.
5. Enable only after verifying the above controls. Test one short fictional
   question with `COPILOT_MAX_MODEL_CALLS=1` and a low global budget. Record
   outcome and quota changes without credentials. Clear the evaluator list
   to disable external calls independently of local calculations.

### Render evaluator configuration

Use a restricted free evaluation service running V2.7.2 and its matching web
build. The V2.7.2 controls appear only after authenticated capability checks.
In Render, open **gridpulse-api > Environment > Environment Variables**.
Add or edit these service-level values directly. The Blueprint omits these
optional settings. Keep the existing origins and Supabase project. Check that
`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` correspond
to that same project and the existing quota migration above is installed.
The server secret is required for the quota RPC. Never copy it into Vercel.

```dotenv
COPILOT_ENABLED=true
COPILOT_PRIVATE_CONTEXT_ENABLED=false
GEMINI_MODEL=gemini-3.1-flash-lite
GUIDE_GEMINI_ENABLED=true
COPILOT_MAX_MODEL_CALLS=1
COPILOT_DAILY_USER_LIMIT=2
COPILOT_DAILY_GLOBAL_LIMIT=5
```

Enter the following two values individually on the API service.

- `GEMINI_API_KEY` takes the raw [Google AI Studio key](https://ai.google.dev/gemini-api/docs/api-key)
  for the free project above. Use a current authorization key restricted to the
  Generative Language API. Omit quotes, Bearer prefixes and JSON. The adapter
  explicitly supplies this key to the Gemini Developer API. Leave Vertex AI
  disabled. A key alone cannot establish model access or available quota.
- `COPILOT_EVALUATORS` takes each approved user's **User UID** from Supabase
  Authentication > Users. Enter canonical hyphenated UUIDs separated by commas,
  without brackets, quotes or a trailing comment. Emails, installation IDs and
  wildcards grant no access. An empty list disables external calls.

Select **Save and deploy** after the release build is available. Check the
[Render save options](https://render.com/docs/configure-environment-variables).
A save without deployment takes effect on the next deploy. Keep the web
application pointed at this API via the existing private account proxy.

1. Verify public `GET /api/v1/copilot/capabilities` reports `gemini=false`.
   In the approved session, check `GET /api/cloud/copilot/capabilities` on the
   web origin for `enabled=true`, `private=false`, `gemini=true` and
   `guide_gemini=true`. A second, unlisted account must see both Gemini flags
   false. If disabled, verify the deployed revision, exact UUID, flags, model
   and presence of server secrets. Capabilities check configuration locally.
2. With the one-call cap, use one fictional demand question in the Copilot
   evaluator option. For Guide, opt in and use one suggested question with
   current evidence. Verify quota deltas and citation IDs. Each model attempt
   costs one reservation even on failure. A multi-step investigation may exceed
   this initial one-call cap. Local mode and free-text Guide search use zero.
3. For a rejected request (400), check the key restriction, model and deployed
   schema. For 401/403 from the provider, check key and project access. GridPulse
   403 before reservation indicates a failed evaluator or context check. For
   429 check the shared budget and provider quota. For 503 use the local option
   or reviewed notes. Avoid repeated retries. Disable Guide assembly alone with
   `GUIDE_GEMINI_ENABLED=false`, or clear `COPILOT_EVALUATORS` and redeploy
   for local-only access.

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
The server-only key is scoped to automation, publication, account deletion and
two restricted Copilot RPCs for quota reservation and reviewed confirmations.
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
- Deploy the Docker web service defined in `render.yaml`, with root `services/api` and health check `/health`. The image uses the uv lockfile, binds to `0.0.0.0` on Render's assigned port and includes one worker and one analysis slot. Keep the web-origin allowlist narrow. Free instances have operational limitations, including idle spin-down. [Render Docker](https://render.com/docs/docker) · [Render free services](https://render.com/docs/free).
- Plan for Supabase Auth and Postgres with row-level security and reviewed migrations. Store provider credentials on the backend.
- Configure Brevo and the scheduler using the launch runbook. Validate the
  weather API terms, email quotas and user opt-in before enabling daily plans.
  [Open-Meteo terms](https://open-meteo.com/en/terms).

Revalidate free-tier hosting limits and API access terms before any deployment. The local demo does not require Docker or cloud accounts.
