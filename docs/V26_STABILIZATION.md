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
No reset links or account identifiers are recorded here. End-to-end login,
password recovery, two-account isolation and account-deletion gates remain
open until both test accounts are confirmed and the tests are exercised.
The disposable accounts are retained temporarily for those checks, then must
be removed.

Server Auth form fields now enforce the same new-password length as the
browser and reject absent/malformed email or file-valued credential submissions.
The shared limits prevent UI/server drift; existing shorter passwords remain
eligible for sign-in. Reset errors no longer surface raw provider messages.
Eight native Node validation assertions passed. The provider's own policy
remains authoritative; this change does not alter production Auth settings.

## Release gates

- [ ] Two authorized disposable accounts, fresh login and verified email delivery.
- [ ] Registration, recovery, logout, token refresh and welcome/onboarding flows
  against the canonical hosted origin.
- [ ] Bidirectional account API and direct PostgREST access checks for household,
  bill, analysis, preferences and private plans, including foreign owner writes.
- [ ] Disposable account deletion: verify authenticated access is denied afterwards
  and owned rows removed, without touching real accounts.
- [ ] Verify Render production revision, health, exact CORS, and browser/API
  error handling; measure cold starts and bounded requests.
- [ ] Resolve Supabase Auth SMTP and independently verify inbox delivery.
- [ ] Keep optional private Copilot and recurring notifications disabled until
  their separately documented activation checks pass.
- [ ] Full CI on the candidate; hosted authenticated smoke test before release.

Do not record credentials, tokens, mailbox contents, private records or raw
provider prompts. See [stabilization evidence](STABILIZATION.md) and
[launch runbook](LAUNCH_RUNBOOK.md).
