# Launch GridPulse

Cloud setup is optional for local guest mode. The scheduler and notification
delivery start disabled.

## 1. Apply Supabase migrations

Sign into the Supabase CLI and link the intended project from the repository
root. Use `supabase init` only if both local config files are absent.

```powershell
npx.cmd --yes supabase@3.6.0 login
npx.cmd --yes supabase@3.6.0 link --project-ref YOUR_PROJECT_REF
npx.cmd --yes supabase@3.6.0 db push --remote --dry-run --skip-vault
npx.cmd --yes supabase@3.6.0 db push --remote --skip-vault
```

Review the exact pending migrations before the last command. Apply the email
migration before starting the new worker. It preserves the historical Telegram
tables and outcomes and retires pending bot jobs. Each email subscription needs
its own verified account and explicit opt-in.

For local integration checks use the two environment examples. Both apps receive
the Supabase project URL and publishable key. Only the API receives
`SUPABASE_SECRET_KEY`. [Supabase configuration](DEPLOYMENT.md#optional-supabase-setup).
[Local startup](../README.md#start-locally-on-windows).

## 2. Configure Brevo

Verify the sender/domain in Brevo. For GridPulse notifications, set
`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME` on the API.
`BREVO_REPLY_TO_EMAIL` is optional. Keep all Brevo settings out of Vercel
public variables. Keep `NOTIFICATIONS_ENABLED=false` through the initial
deployment. [Brevo transactional email API](https://developers.brevo.com/reference/send-transac-email).

For signup and recovery email, configure Brevo SMTP separately in Supabase
Authentication. Keep email confirmation enabled. Test both flows using the
canonical app origin and exact verification and recovery callbacks.
[Supabase SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp).

The GridPulse budget defaults to 100 attempts per UTC day and accepts 1–200.
Each provider attempt and each ambiguous send consumes a slot. Manual tests
have a smaller shared allowance and a per-account cooldown and rolling quota.
Leave capacity for Auth and other Brevo use, accounting for the provider reset
time and current plan. [Brevo Free plan limits](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan).

## 3. Deploy Render and Vercel

Import the repository as a Render Blueprint from `render.yaml`, or create a Docker
web service rooted at `services/api`. Configure the API variables from its
example and verify `/health`. The backend container uses one worker and bounded
scientific concurrency. Measure actual memory and latency on the intended plan.
[Render Docker](https://render.com/docs/docker).

Use `apps/web` as the Vercel root. Set `NEXT_PUBLIC_API_BASE_URL` to the HTTPS
Render origin and `NEXT_PUBLIC_SITE_URL` to the canonical frontend origin.
Set both public Supabase settings before building. On Render, set
`APP_PUBLIC_URL` to the exact frontend HTTPS origin and list it in
`GRIDPULSE_CORS_ORIGINS`. Update Supabase's Site URL and allowed callback URLs.
[Vercel monorepos](https://vercel.com/docs/monorepos).

## 4. Activate scheduling and verify delivery

Set the backend `SCHEDULER_SECRET` to a unique random URL-safe value of at least
32 characters. Add the matching GitHub Actions secret and repository variable
`GRIDPULSE_API_URL` for the HTTPS backend. Set `GRIDPULSE_AUTOMATION=enabled`
and manually dispatch **Energy scheduler**. Check that the public Twin updates.
Set `NOTIFICATIONS_ENABLED=true` on the API when Brevo and the sender are ready.

In **Settings → Email notifications**, confirm the recipient matches the
verified account, choose a household and timezone, and queue a test email.
Run the scheduler manually, check the acceptance status and Brevo logs, and
verify the message in the recipient inbox. Save an explicit daily opt-in and
exercise **Stop daily emails**. Supabase Auth uses its own SMTP path.

The GitHub workflow runs on a best-effort five-minute interval. PostgreSQL
enforces leases and daily deduplication. Daily plans can recover a missed
window within 90 minutes. A test expires after 30 minutes. Brevo 429 responses
use provider retry delays. Timeouts and ambiguous responses use `unknown`.
The UI labels accepted messages separately from inbox delivery.

## 5. Troubleshoot

- Test stays queued. Check workflow activation, scheduler logs and the API delivery flag.
- Brevo rejects a send. Check the API key, sender verification and Brevo logs.
- Login loops. Check Site URL, allowed callback URLs, cookies and Auth SMTP.
- Browser API errors. Check production CORS and the build-time API URL.
- Twin is stale. Check the last completed snapshot and the scheduler logs.

Render free instances can sleep and GitHub schedules can run late. Revalidate
hosting and weather usage terms before launch. [Render free services](https://render.com/docs/free).
[Open-Meteo terms](https://open-meteo.com/en/terms).
[Vercel Hobby](https://vercel.com/docs/plans/hobby).

## Energy Copilot verification

On 13 December 2026 a local FastAPI turn using the public Karachi coordinates
retrieved a live Open-Meteo forecast at 06:27 UTC for 14 December. The demand
and dispatch tools completed in the same turn. The returned washer window
was 11:00–12:00 PKT and the pump window was 11:00–11:30 PKT.

Local PGlite with simulated auth roles exercised the account and Copilot
migrations, usage caps, denied RPC access, cross-owner isolation, expired
and stale proposals and duplicate confirmation. The SDK test used intercepted
HTTP. Neither hosted Supabase nor live Gemini was tested.

Before enabling the evaluator cohort, record the staging date and release,
two-account isolation results, rejection of an expired or changed proposal,
one confirmed plan after a retry, and budget deltas for a single fictional
Gemini request. Verify that private and ineligible turns consume no provider
quota. Follow [deployment restrictions](DEPLOYMENT.md). Omit tokens, personal
records and raw conversations from launch evidence.
