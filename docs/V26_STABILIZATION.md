# V2.6 stabilization

The release is a feature freeze. Do not activate notifications or broaden external
AI eligibility to satisfy a test. Use disposable synthetic records, never a real
household, to exercise authenticated integrations.

## S6.1 · 18 December 2026

Baseline: main at `cb4d4cbe9e9ff044377d7f5ea4b24c2d71dc81af`. PR #3 was merged,
and its frontend and backend CI jobs passed. The canonical Vercel production
alias was READY and pointed to that merge commit. The connected Supabase project
was ACTIVE_HEALTHY; its six recorded migrations matched the repository.

Read-only production catalog checks confirmed RLS enabled on all 17 public
tables, owner predicates on private account tables, no anonymous SELECT access
to private tables and no authenticated access to nine server-managed tables
without policies. The two public Digital Twin tables are intentionally readable.
The account-owned records have cascading foreign key paths from Auth users
(including Copilot plans through installations). This does not substitute for
live two-user requests or a disposable account-deletion test.

The security advisor identified nine intentional deny-by-default RLS tables and
one authenticated security-definer notification RPC. Its existing implementation
binds ownership to auth.uid(), validates the chosen installation and verified
recipient, and caps tests. The warning is retained for explicit review; do not
open policies on those tables or remove the RPC grant without redesigning
notification access. A leaked-password-protection warning remains; the provider
documents that protection as a Pro-and-above option. The performance advisor
reported seven uncovered foreign keys and two unused indexes; schedule index
review for V2.7, not an automatic production migration.

Initial source changes cover the previously unbounded account-proxy request
body read, with the same 64 KiB and 10-second limits as the backend, private
no-store errors, and graceful client errors for non-JSON hosting failures and
unreachable services. Native Node 24 stream regression assertions passed for
complete, exact-limit, oversized, incomplete, and failed streams; the repository
Vitest regression suite and CI passed for the initial candidate (run 50273993707).
The Vercel preview returned 401 for signed-out account access and 404 for an
unknown cloud path; both responses were JSON with private, no-store headers.

## S6.2 · 18 December 2026

Read-only Render inspection identified the production service on main and
the older staging service. Production was live at commit
`2365395338f96a2b0ef6246925527c1ada590b57`; the later main merge was frontend-only.
The production service has a free Docker instance without an explicit HTTP
health check path; staging has /health. The repository blueprint already declares
/health, but the current production service settings do not match it. The
connector has no service health-check update operation. No deployment or
service settings were changed in this pass.

An initial short probe timed out. A subsequent /health request returned 200
in 3.66 seconds, public Copilot capabilities returned 200 in 2.65 seconds with
private context and Gemini disabled, and the account API CORS preflight allowed
the canonical frontend (200) while denying an unlisted origin (400). These are
individual probes, not a load test. The production environment names include
Supabase and Brevo settings but no scheduler secret among service-local keys.
Do not enable recurring notifications as part of this milestone.

Two explicitly authorized disposable Auth API signups returned HTTP 200 with
unconfirmed accounts and no session. Both corresponding confirmation messages
reached the controlled inbox. Brevo rewrote the links through email tracking.
Automated consumption was stopped pending confirmation through the inbox and
tracking configuration review. Supabase recommends disabling email tracking
for custom SMTP Auth emails; see [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates#email-tracking).
No reset links or account identifiers are recorded here. Subsequent hosted
verification is recorded under S6.3 below.

Server Auth form fields now enforce the same new-password length as the
browser and reject absent/malformed email or file-valued credential submissions.
The shared limits prevent UI/server drift; existing shorter passwords remain
eligible for sign-in. Reset errors no longer surface raw provider messages.
Eight native Node validation assertions passed. The provider's own policy
remains authoritative; this change does not alter production Auth settings.

## S6.3 · 18 December 2026

Both authorized disposable accounts received the confirmation email and became
verified in Supabase. Both subsequently obtained valid sessions through the
hosted provider; a refresh succeeded for Account A. The user-reported final
confirmation redirect went to 127.0.0.1 (connection refused). The confirmation
itself succeeded, but this is a hosted signup/recovery release blocker.

The Vercel project had no NEXT_PUBLIC_SITE_URL. The production environment now
has the canonical value `https://gridpusle-ai.vercel.app`; this takes effect
with the next deployment. No production deployment was triggered. Supabase's
Site URL and exact callback allowlist need dashboard verification/correction:
the canonical origin, /auth/callback, and /auth/callback?flow=recovery; retain
local-development entries. The connector does not expose this Auth setting.
The dashboard sign-in wall prevented direct verification. The browser callbacks
and recovery flow have not yet passed; do not treat provider login as an
end-to-end browser result.

Both accounts started with empty data and created separate synthetic household,
bill, and energy-analysis fixtures. Hosted API own-record listings succeeded;
foreign household and bill edits, foreign bill deletion and attachment, and
foreign analysis reads were rejected. Direct authenticated PostgREST requests
returned each account's own records and no foreign records; foreign household
updates affected no rows. Both foreign plan listings were empty, but populated
plan isolation was not proven because private Copilot remains disabled.

Both accounts saved and read their own display name and default installation
with notifications disabled. Foreign default installation assignments returned
422 and preserved the original owner-scoped default. Direct PostgREST tests
returned each account's own profile and preferences, but no foreign rows.

Both disposable accounts were deleted through the hosted account API (204),
and subsequent requests with their previous access tokens returned 401. A
read-only, ID-scoped database aggregate verified zero remaining rows for both
accounts across auth.users, profiles, user_preferences, household_installations,
electricity_bills, energy_analyses and copilot_plans. Temporary credentials were
removed from the test workspace. No real account was changed.

Candidate PR #4 is draft. Full CI for code commit
`d50fd0914cd938a101ef1e6a46e3aab2cd1b1626` passed (run 50284324514);
the Vercel preview was READY. The hosted account tests were against the deployed
production API, not authenticated browser tests of the candidate. No private
AI or notifications were enabled.

## S6.4 · 18 December 2026

The operator reported saving the canonical Supabase Site URL and the two
callback allowlist entries. To verify the change, one previously approved
disposable mailbox alias was re-registered through the Auth API with the exact
canonical signup callback. It returned 200 and the new confirmation email
arrived in the controlled inbox. A scoped query subsequently verified the new
user's confirmation timestamp; provider password login returned 200.
The final browser destination still needs the operator's observation. Direct
provider signup is not sufficient proof of the application's PKCE exchange.

An HTTP form submission using the deployed login page's actual server action
and a cookie jar returned 303 to /welcome; the welcome page returned 200.
Authenticated /api/cloud/installations returned 200 and an empty list; the
account page returned 200. Submission of the account sign-out form returned
303 to /login, and a subsequent cloud request returned 401. The unauthenticated
/recover page returned 200; /auth/reset without a session redirected to /recover.
Both canonical callbacks without credentials safely redirected to /login with
private, no-store and no-referrer headers. These are HTTP integration checks,
not a rendered browser/onboarding completion test. The temporary account is
retained only for operator-assisted same-browser recovery; delete it and verify
cleanup immediately after that check. No notifications or private AI were
enabled.

Full CI on docs commit `1eb75ddce0bb212d0efde57391beced061e6fac8` passed
(frontend and backend, run 50286627489). Its Vercel preview is READY. Using the
connector's authorized preview access, unsigned cloud installation requests
returned 401 and unknown cloud resources returned 404. Production remains
unchanged. The operator will request recovery from the actual hosted form and
open the received email in the same browser to exercise the PKCE flow.

## S6.5 · 18 December 2026

The operator requested recovery from the canonical production website and opened
the email in the same browser. The operator observed the GridPulse new-password
form, submitted a new temporary password, and reached /welcome. A scoped Auth
query confirmed the recovery request for the disposable account. Independent
password login using the previous password returned HTTP 400 invalid_credentials;
the pre-recovery session was rejected by the account API (401). These are
positive recovery and session-revocation results, not simply successful email
delivery. The localhost redirect is no longer observed in the recovery flow.

Because the old account session was correctly revoked, the approved disposable
account cleanup used an ID-and-email-scoped administrative database deletion.
A precondition query confirmed exactly one matching test user and no households,
bills, analyses, or plans. The deletion removed one Auth user. Subsequent scoped
aggregate checks confirmed zero users, sessions, identities, profiles,
preferences, households, bills, analyses and plans for that user. Temporary
test credentials were removed. No real account was changed.

Full CI on the preceding docs commit `382a8986416033b9672d52b8c221c487aa7228ab`
passed (run 50287754935). The candidate remains draft until the remaining
release gates are verified; no production code was promoted.

## S6.6 · 18 December 2026

The Render production service remained configured on main, a free instance
and automatic deploys, but its actual HTTP health-check path was empty even
though the repository blueprint declares /health. Render's latest-deploy
record said live at `2365395338f96a2b0ef6246925527c1ada590b57`. Six low-volume
production probes, including /health twice, capabilities, account access and
both CORS preflights, instead returned HTML HTTP 502; a subsequent header
check identified Render's `x-render-routing: no-deploy`. The connector's
metrics returned no samples and error-log retrieval returned 503. No resource
utilization or outage root cause can be inferred from those unavailable signals.

A tracked, one-time redeployment of existing main (not the draft V2.6 branch)
was requested after confirming that the latest main revision
`cb4d4cbe9e9ff044377d7f5ea4b24c2d71dc81af` has no diff to the previously live
revision in services/api or render.yaml. Deploy `dep-dcio0h6tlv9c739fheo0` reached
live. Eight sequential probes then passed: /health 200 (4.251 s then 2.933 s),
public Copilot capabilities 200 (private and Gemini false), signed-out account
401, canonical CORS 200, unlisted CORS 400, reviewed Energy Guide retrieval
200 (two citations), and oversized request 413. These elapsed times include
network overhead; they are not load-test results or an isolated cold-start
measurement. The provider's HTTP health-check path still needs configuration;
the connector has no service-settings update operation. See
[Render health checks](https://render.com/docs/health-checks).

The candidate now normalizes network errors, deadlines, HTML gateway errors,
malformed JSON, and unstructured rate-limit responses across public reference,
forecast, analysis, dispatch, investment, household validation, Digital Twin,
and Copilot requests. Structured API errors and deliberate cancellation are
preserved. The private proxy converts non-JSON upstream responses to a private
no-store JSON error, retains Retry-After for JSON 429 responses, and signs the
user out after a successful 204 account deletion only. No automatic retry of a
calculation or write was added.

The new mocked-provider checks exercise Gemini 429 and 503 responses without
external calls and verify that reviewed guide notes/citations survive provider
429, 503, and timeouts. The SDK test uses explicit mock HTTP transports to avoid
real network requests or dependence on the local SOCKS proxy setup. The
in-process rate limiter test covers the global cap across distinct synthetic
peers, CORS on rejection, health availability, and recovery after the window.
No live high-volume requests, private AI activation or recurring notifications
were used.

Local Python 3.12, `uv sync --locked`, `uv run --locked ruff check .`,
`uv run --locked ruff format --check .`, and `uv run --locked pytest -q`
passed: 128 tests, one existing Starlette TestClient deprecation warning.
Node 24, `npm ci --no-audit --no-fund`, typecheck, lint, Vitest (52 tests),
and Next.js production build passed. Earlier test attempts identified the
machine's missing SOCKS dependency for the SDK mock and an obsolete raw HTTP
error-message assertion; both were addressed in the tests without changing
dependencies. No production V2.6 code was promoted.

## S6.7 · 19 December 2026

The operator updated the production Render health-check path. A fresh service
read confirmed /health, main and automatic deploys. The settings-triggered
deployment `dep-dciockcs728c73do8eig` reached live on the existing main revision;
a direct /health probe returned HTTP 200 in 3.66 s. This closes the health-check
configuration item, not the longer-term uptime and cold-start observation.

Full CI on candidate `2553d9c620985d573962d8b1ce2667f0346f7612` passed (run
50365249380). Ten additional mocked-provider regression cases exercise signup
PKCE exchange, recovery and failed callback redirects; owner-scoped welcome
completion, bad input and provider write failure; verified session forwarding,
session mismatch, cross-origin write rejection, and account-delete signout
only on upstream HTTP 204. They make no external network requests and do
not replace hosted end-to-end evidence. Local TypeScript, lint, all 62 Vitest
tests and the production Next.js build passed.

The operator completed fresh registration using the canonical application,
confirmed the email and reached the dashboard. Scoped database aggregates
confirmed verified email, completed welcome metadata and one profile, with
no household, bill, analysis or plan records. On the code-equivalent V2.6
preview the operator signed in and confirmed authenticated
/api/cloud/installations returned the expected empty list. The final
test-only candidate preview returned unauthenticated 401 and unknown-path
404, both private, no-store JSON. CI run 50370218123 passed both jobs
(128 API tests and 62 web tests locally; types, lint and the production
build passed). The approved disposable account was removed using an exact
ID-and-email scoped deletion after verifying the empty fixtures. Scoped
checks found zero users, sessions, identities, profiles, preferences,
households, bills, analyses and plans. No real account was changed.

This closes the functional stabilization release gates for a limited
deployment. The remaining operational items below are explicitly deferred
rather than claimed as passed: free-tier natural cold starts, sustained
uptime/metrics, the account-wide SMTP email tracking review, and activation
checks for disabled features. This is not evidence of production-scale
capacity, an uptime SLA, or readiness to enable private AI or scheduled
delivery. No personal credentials or test account identifiers are recorded.

## Release gates

- [x] Two authorized disposable accounts, fresh provider login and verified email delivery.
- [x] Hosted login, welcome landing, account proxy and logout HTTP integration.
- [x] Same-browser recovery and password change; prior password and session rejected.
- [x] Hosted registration callback and completed onboarding; dashboard reached,
  provider refresh passed for a prior disposable session.
- [x] Bidirectional account API and direct PostgREST access checks for household,
  bill and analysis records, including foreign owner writes.
- [x] Bidirectional profile and preference isolation, including foreign defaults.
- [ ] Deferred activation gate: populated private plan isolation; private mode remains disabled.
- [x] Disposable account deletion: verify authenticated access is denied afterwards
  and owned rows removed, without touching real accounts.
- [x] Verify Render production revision, directly recover lost routing, confirm health,
  exact CORS and public/account protection; local bounded-request and failure regressions.
- [x] Configure production /health in Render and verify a live settings deployment.
- [x] Hosted candidate signed-out and unknown-path error handling; authenticated smoke.
- [ ] Operational follow-up: observe natural cold starts, sustained uptime and metrics.
- [x] Supabase Auth signup and recovery emails reach the controlled inbox.
- [ ] Operational follow-up: review email tracking settings for other authentication flows.
- [x] Keep optional private Copilot and recurring notifications disabled until
  their separately documented activation checks pass.
- [x] Full CI on the functional candidate; hosted authenticated smoke test.
- [ ] Verify the final main deployments and production smoke after merge.

Do not record credentials, tokens, mailbox contents, private records or raw
provider prompts. See [stabilization evidence](STABILIZATION.md) and
[launch runbook](LAUNCH_RUNBOOK.md).
