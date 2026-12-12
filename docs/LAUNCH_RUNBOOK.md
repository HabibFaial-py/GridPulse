# Launch GridPulse

Cloud setup is optional for local guest mode. Complete these steps in order when
launching.

## 1. Supabase and local settings

Create a Supabase project and copy its HTTPS origin, publishable key and server-only
secret key. From the repository root, install/use the Supabase CLI. Run the init step
once if `supabase/config.toml` is absent.

```powershell
supabase init
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push --dry-run
supabase db push
```

Apply the timestamped migrations for accounts, the public Twin and automation in that
order. Set up email/password Auth and confirmation. Configure SMTP, the canonical
frontend Site URL and its permitted callbacks. Use the redirect and template settings
in the deployment guide. Google OAuth is optional. [Supabase configuration](DEPLOYMENT.md#optional-supabase-setup).

For local integration checks, copy the API and web example environment files to
`services/api/.env` and `apps/web/.env.local`. Set the Supabase URL and publishable
key in both apps. The backend alone receives the secret key as `SUPABASE_SECRET_KEY`.
Keep `NOTIFICATIONS_ENABLED=false` while checking registration, login, reset and
guest behavior. [Local startup](../README.md#start-locally-on-windows).

## 2. Telegram credentials

Create a bot through BotFather. Store the token privately and use its username
without `@`. Generate two independent 32-byte URL-safe values for the webhook and
scheduler. Use a private terminal.

```powershell
uv run --no-project python -c "import secrets; print(secrets.token_urlsafe(32)); print(secrets.token_urlsafe(32))"
```

Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` and
`SCHEDULER_SECRET` on the API service. Never use a frontend public variable for them.
Keep shell transcripts and any raw Bot API exceptions private.

## 3. Deploy Render and Vercel

Import the repository as a Render Blueprint from `render.yaml`, or create a Docker
web service from `services/api` with the free instance plan. Set the API variables
from its example. Confirm `/health` returns HTTP 200. The Docker image runs as a
non-root user with one worker, one concurrent analysis and numeric-library thread
limits. Measure memory and latency before deciding whether this instance is sufficient.
[Render Docker](https://render.com/docs/docker).

Create a Vercel Next.js project with root directory `apps/web`. Set
`NEXT_PUBLIC_API_BASE_URL` to the HTTPS Render origin, `NEXT_PUBLIC_SITE_URL` to the
canonical frontend origin, and both public Supabase variables. Redeploy after changing
build-time variables. On Render, set `APP_PUBLIC_URL` to the exact Vercel HTTPS
origin. Set `GRIDPULSE_CORS_ORIGINS` to a JSON array containing that origin.
Update Supabase Site URL and the permitted `/auth/callback` and recovery callback
URLs. Add explicit preview origins where needed. [Vercel monorepos](https://vercel.com/docs/monorepos).

## 4. Register the webhook

Supply the three variables below via the process environment or a secret manager.
Run this from a private PowerShell terminal after Render is reachable.

```powershell
if (-not ($env:TELEGRAM_BOT_TOKEN -and $env:TELEGRAM_WEBHOOK_SECRET -and $env:GRIDPULSE_API_URL)) {
    throw 'Set the private bot token, webhook secret and HTTPS API origin.'
}
$target = $env:GRIDPULSE_API_URL.TrimEnd('/') + '/api/v1/telegram/webhook'
$uri = 'https://api.telegram.org/bot' + $env:TELEGRAM_BOT_TOKEN + '/setWebhook'
$payload = @{url=$target;secret_token=$env:TELEGRAM_WEBHOOK_SECRET;allowed_updates=@('message');max_connections=4}
try {
    $result = Invoke-RestMethod -Method Post -Uri $uri -ContentType 'application/json' -Body ($payload | ConvertTo-Json -Compress)
    if (-not $result.ok) { throw 'Telegram refused registration.' }
    'Webhook registered.'
} catch { throw 'Webhook registration failed. Check the BotFather token, HTTPS backend and secret.' }
```

Use the same pattern with `/getWebhookInfo` to check status or `/deleteWebhook`
and body `{"drop_pending_updates":false}` to remove the webhook. Keep `getWebhookInfo`
errors private. [Telegram Bot API](https://core.telegram.org/bots/api).

## 5. Activate scheduling

Add repository variable `GRIDPULSE_API_URL` with the HTTPS Render origin and
repository secret `SCHEDULER_SECRET` with the matching backend secret. With these
in place, set repository variable `GRIDPULSE_AUTOMATION` to `enabled` and manually
dispatch **Energy scheduler**. Check that the Twin publishes the first result. Then
set `NOTIFICATIONS_ENABLED=true` on Render for actual delivery. Until the activation
variable is enabled, the workflow skips all jobs.

GitHub requests one batch every five minutes on the default branch. PostgreSQL
enforces leases and daily deduplication. A missed window can be recovered for up to
90 minutes. Weather warm-up and Twin publication are hourly. A failed refresh
retains the last completed Twin analysis. Safe transient failures retry with backoff
and Telegram rate-limit delays. A send with an uncertain outcome is marked
`unknown` and is not repeated automatically. Direct Telegram command replies
lack a delivery receipt. [GitHub scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

## 6. Verify and troubleshoot

- **Guest:** generate a plan, open schedule and risk, compare a What-If and preview a
  notification with network credentials absent.
- **Accounts:** test email confirmation, recovery, saving household records and
  history. Use two accounts to test RLS and cross-owner attachment rejection.
- **Telegram:** generate a link in Settings, open the private chat and send Start.
  Enter the six-digit code in Settings. Opt in, choose the household and schedule,
  queue a test, and manually dispatch the scheduler. Check the delivery receipt,
  bot commands, Stop and disconnect. Test account deletion with a disposable account.
- **Twin:** check published time, history, stale status and signed-out access.
- **401:** verify the webhook or scheduler header and the matching secret.
  **503:** check Supabase and optional integration settings and migration status.
  **Test stays pending:** confirm workflow activation, API delivery flag and recent
  scheduler logs. **Login loop:** check site origin, allowed callbacks, cookies
  and email setup. **Browser API error:** check CORS and the built API URL.
- Render free services can sleep and GitHub schedules can run late. Verify usage
  eligibility, free limits and non-commercial weather access before publishing.
  [Render free services](https://render.com/docs/free).
  [Open-Meteo terms](https://open-meteo.com/en/terms).
  [Vercel Hobby](https://vercel.com/docs/plans/hobby).
