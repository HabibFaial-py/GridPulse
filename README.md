# GridPulse AI

GridPulse helps households decide when to run appliances and how much battery to
keep for a power outage. Start at `/onboarding` with your equipment and a few
household estimates. Guests can run weather-based or synthetic analyses with
household settings, preferences and up to eight complete runs saved on the
device. Account mode adds cloud installations and analysis history once Supabase
is configured.

V2.1 adds an optional **Smart demand estimate** in setup and My Home.
It uses the typical half-hour pattern of a small PRECON sample. Enter total
30-day household use to scale the pattern when you know it. Manual demand
remains the default. The API includes a small JSON profile and needs no
training libraries. See the [model card and local training commands](docs/ML_MODEL_CARD.md).

V2.2 adds [Energy Copilot](docs/COPILOT.md) at `/energy-copilot`. Set
`COPILOT_ENABLED=true` in the local API environment to try a fictional Karachi
home. Select Simulated solar and ask “Compare 5, 10 and 15 kWh batteries with
one AC”. Follow up with “What if I increase the charge to 80%?”.
Local mode needs no AI key. Gemini is restricted to eligible professional
evaluators. See [deployment and privacy](docs/DEPLOYMENT.md).

V2.3 adds [SmartScan](docs/SMARTSCAN.md) to My Home and onboarding, and
electricity bill history at `/bills`. Document recognition runs in the
browser. Review and confirm any value before it reaches household setup
or bill history.

| Product surface | Routes |
| --- | --- |
| Public | `/`, `/twin`, `/calculator`, `/reference` |
| Energy Copilot | `/energy-copilot` · reference scenarios and optional account calculations |
| Electricity bills | `/bills` · SmartScan, monthly trends and saved billing records |
| Planning | `/onboarding`, `/dashboard` (Today), `/schedule` (Energy Plan), `/outage` (Outage Planner), `/what-if` (What-If Lab), `/risk` |
| Daily Copilot | `/copilot` · today and tomorrow plans with email previews |
| Saved data and settings | `/history`, `/household`, `/settings` |
| Accounts | `/login`, `/register`, `/recover`, `/account` |

The public Karachi reference household uses the same forecast, solver and outage simulator.
It shows the reference installation and source status for live, cached, stale or
synthetic data. Saved forecasts and simulated reliability describe modeled outcomes.

Brevo delivers daily energy emails to accounts that opt in with a verified
Supabase email address. The PostgreSQL-backed scheduler also refreshes the
public reference. Guest mode includes email previews from computed plans.
The [launch runbook](docs/LAUNCH_RUNBOOK.md) covers SMTP, transactional delivery
and deployment.

GridPulse AI is an advisory-first platform for exploring household solar generation, batteries and load shedding in Karachi, Pakistan. Milestone 0 delivers a public reference dashboard backed by a deterministic synthetic household. The API provides system assumptions and half-hour profiles for solar production, fixed demand, grid availability and illustrative tariffs.

The dashboard also solves a 24-hour advisory dispatch using SciPy MILP and HiGHS. Open the reference dashboard, set the reserve, terminal charge and grid policy, then select **Calculate dispatch** to view the battery trajectory, import cost, exports, unserved demand and appliance schedule. All tariff figures are illustrative.

The repository contains two independently runnable applications. Next.js fetches and validates JSON in the browser. FastAPI validates the fixture against strict Pydantic domain models and publishes the contract in OpenAPI. See [Architecture](docs/ARCHITECTURE.md) and [current status](docs/STATUS.md).

## Solar Investment Planner

Open `/investment` in the workspace to compare solar and battery quotes
against a household budget and backup target. The planner uses bounded
seasonal dispatch, user-entered costs and tariff assumptions, and prints a PDF
feasibility report from the computed results. `/historical-performance` shows
the full-year and archived-forecast reference experiments.

Prefetch 2024 Karachi weather from `services/api` with
`uv run --locked python -m gridpulse.simulation.research fetch 2024-01-01 2024-12-31`.
The archive stays in the ignored `.history` cache. See the
[historical simulation and financial methodology](docs/HISTORICAL_INVESTMENT.md).

## Start locally on Windows

On Today, select a planning day and choose **Run a new analysis**. Use **Adjust
the rest of today** to enter a charge for the next half-hour, report an outage
and confirm completed or running appliances. Outage Planner provides immediate
backup arithmetic and a separate weather-based dispatch. What-If Lab tests a
copy of your settings against an unchanged run or a saved analysis. The
standalone scientific workbench remains at `/reference`.

| API | Request |
| --- | --- |
| `POST /api/v1/forecast` | Send `{}` for tomorrow's live forecast, aligned weather, estimated loads and provenance. |
| `POST /api/v1/analysis` | Send the same inputs for dispatch, paired risk metrics, scenario outcomes and reserve alternatives. |
| `POST /api/v1/replan` | Send a configuration snapshot and reported charge. Optionally specify availability overrides and appliance outcomes for the rest of today. |

For an offline example, submit `{"mode":"synthetic","risk":{"seed":42,"count":500}}`.
All dates use Asia/Karachi. Live weather requires outbound HTTPS. Local non-commercial
use needs no provider key. Settings and input ranges appear in the API at `/docs`.

Prerequisites are Git, uv, Python 3.12 and Node.js 22.13 or newer with npm. CI targets Node.js 24. Invoke `npm.cmd` in PowerShell.

From the repository root, start the API in one terminal.

```powershell
Set-Location .\services\api
uv sync --locked
uv run --locked uvicorn gridpulse.main:create_app --factory --host 127.0.0.1 --port 8000
```

Start the web application in a second terminal from the repository root.

```powershell
Set-Location .\apps\web
npm.cmd ci
npm.cmd run dev -- --hostname 127.0.0.1
```

| Local surface | URL |
| --- | --- |
| Landing page | http://127.0.0.1:3000/ |
| Energy dashboard | http://127.0.0.1:3000/dashboard |
| API health | http://127.0.0.1:8000/health |
| Reference JSON | http://127.0.0.1:8000/api/v1/demo/reference-household |
| Interactive API documentation | http://127.0.0.1:8000/docs |

With the API running, request the default plan in PowerShell.

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/v1/demo/optimize -ContentType application/json -Body '{}'
```

For a standalone Python solve, run this in the service environment.

```python
from gridpulse.optimization.dispatch import optimize_dispatch
from gridpulse.optimization.models import DispatchPolicy
from gridpulse.simulation.reference import create_reference_household

plan = optimize_dispatch(create_reference_household(), DispatchPolicy(reserve_soc=0.5))
print(plan.net_grid_cost, plan.currency)
```

Local defaults work without environment files. For overrides, copy `services/api/.env.example` to `services/api/.env` and `apps/web/.env.example` to `apps/web/.env.local`. See [deployment and configuration](docs/DEPLOYMENT.md).

For a production-like frontend, use `npm.cmd run build` followed by
`npm.cmd start -- --hostname 127.0.0.1`. From the repository root, start the
backend container on an alternate local port with:

```powershell
docker build --tag gridpulse-api services/api
docker run --rm --memory 512m --cpus 1 --publish 127.0.0.1:8010:8000 gridpulse-api
```

Set `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8010` in the web environment before
building when using that alternate port.

## Validate changes

Run the API checks from `services/api`.

```powershell
uv sync --locked
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest
```

Run the web checks from `apps/web`.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

GitHub Actions runs the same checks for both applications.
