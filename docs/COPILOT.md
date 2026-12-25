# AI Copilot

The workspace at `/energy-copilot` uses the existing planner and replay engine.
Daily Briefing (`/copilot`) provides the daily email preview and scheduled jobs.

## Processing a turn

1. FastAPI checks the feature flag and context. Public requests use the fictional
   Karachi installation. The account path verifies Supabase Auth, filters by the
   authenticated owner and installation, and uses the caller's RLS token for reads.
2. `agents/context.py` recognizes bounded household language in English, Urdu and
   Roman Urdu. It resolves dates, equipment, percentages and duration locally.
   Unsupported requests need rephrasing. Current charge for replanning must come
   from the separate input, even when a percentage appears in the question.
3. Local mode constructs typed calls directly. For approved professional tests,
   `Provider.step` takes a closed vocabulary of concepts, comparison axis, previous
   task and language. The Google SDK retains the full native candidate within the
   turn and pairs ordered function responses with their IDs. Only completion,
   shortfall and load categories are sent back when another round is necessary.
   The server stops when the requested evidence is complete. For “improve backup”
   the model can use the initial replay to choose an AC or capacity comparison.
4. `registry.py` defines strict Pydantic schemas. Most functions take no model
   parameters because the server has already bound the scenario. Comparison takes
   an allowed dimension. Unknown, repeated, out-of-scope and malformed calls fail.
   There is no general HTTP, SQL, filesystem, code execution or notification tool.
5. `science.py` invokes existing algorithms. Only completed tools generate progress.
   The browser renders backend results and localized summaries. Model prose and
   reasoning are never displayed. A failed turn cannot create a proposal.

| Tool | Evidence returned |
| --- | --- |
| `get_household` | Selected system ratings and midnight charge |
| `get_weather_forecast` | Open-Meteo validity, retrieval time, freshness, cloud, temperature and PV |
| `predict_household_demand` | PRECON v2.1 population profile or manual estimate with assumptions |
| `optimize_energy_plan` | MILP schedule, stored energy, net grid cost, imports and unmet demand |
| `simulate_outage` | Full half-hours served, unmet kWh and conditional replay outcomes |
| `compare_scenarios` | Up to three options, deltas against the first, ties among tested cases |
| `replan_energy` | Next-boundary schedule with confirmed charge, completed cycles and grid update |
| `get_analysis_history` | Up to three saved analysis summaries, private local mode only |
| `propose_plan` | Review reference to a successful daily or remaining-day calculation |

See [physical assumptions](ENERGY_MODEL.md) and [deployment](DEPLOYMENT.md).
Costs use unverified tariffs. These are advisory calculations with no hardware access.

## State and authorization

Public endpoints use `/api/v1/copilot`. Authenticated endpoints use
`/api/v1/account/copilot` via the existing Next.js cloud proxy. Both expose
`GET capabilities`, `POST turns` (including structured results) and
`GET progress/{request_id}`. Progress is ephemeral. The browser keeps the last
six exchanges in memory. Reset discards them and the previous-result handle.
Up to 128 snapshots of typed assumptions and results live in one process.
Handles expire after 15 minutes or at the next replan boundary, whichever is
earlier. Expired handles are rejected and pruned on subsequent turns. No raw chat
is written to the database. Restarting the process clears temporary state.

Account-only `GET proposals/{id}` verifies the current installation revision and
marks a review. `POST proposals/{id}/confirm` requires an explicit action and
confirmation. Only the server supplies the snapshot, owner and revision to
the restricted SQL function. It locks the owned installation, checks expiry
and version, then inserts a distinct plan or also updates battery capacity.
The proposal UUID deduplicates retries. Original analyses remain intact.
`GET plans/{installation_id}` returns the three latest confirmed snapshots.
Reference proposals cannot be applied. Account data never enters Gemini, even
when private local calculations are enabled.

## Evaluator recovery

[Render evaluator settings](DEPLOYMENT.md#render-evaluator-configuration) enable
an opt-in fictional home independently of private mode. Changing context clears
the active conversation. A failed evaluator turn can run as a new local
reference question without its Gemini handle or another provider reservation.
This keeps partial provider steps out of local history. The provider adapter
sends typed function declarations and validates all arguments locally.
A provider 400 maps to a sanitized configuration error (HTTP 503), rate
limits remain 429 and temporary unavailability returns 503.

## Limits and failure handling

One investigation at a time per worker shares the existing analysis semaphore.
A timed-out solver holds its slot until the bounded native solve returns.
The SDK has a single HTTP attempt per round. Each attempt reserves durable
per-user and global quota in one database transaction before provider I/O.
Limits reset at Karachi midnight. An unavailable quota store fails closed.
There is no automatic paid fallback. The normal planner remains independent.
Use the explicit simulated solar selector if weather is unavailable.
