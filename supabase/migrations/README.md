# GridPulse migrations

Apply migrations in timestamp order. The first creates accounts and user records.
The second creates the public Digital Twin. The third adds the Copilot queue,
Telegram linking, delivery state and scheduler leases. The fourth retires bot
delivery and adds verified-email consent and a durable Brevo budget. The fifth
adds durable Gemini quota and proposal confirmations. The sixth adds
owner-scoped electricity bill records and duplicate billing-month enforcement. Follow the
[launch runbook](../../docs/LAUNCH_RUNBOOK.md).
