# GridPulse AI

GridPulse is an advisory household energy workspace. Start at `/onboarding` to configure
solar, battery, appliances, tariff and outages. Guests can run live or synthetic analyses
without an account. Household settings, preferences and the latest eight saved runs stay
on the current browser. Account mode adds cloud installations, saved analysis and preferences
once Supabase is configured.

| Product surface | Routes |
| --- | --- |
| Public | `/`, `/twin`, `/calculator`, `/reference` |
| Planning workspace | `/onboarding`, `/dashboard`, `/schedule`, `/what-if`, `/risk` |
| Daily Copilot | `/copilot` · today and tomorrow plans with notification previews |
| Saved data and settings | `/history`, `/household`, `/settings` |
| Accounts | `/login`, `/register`, `/recover`, `/account` |

The public Karachi Digital Twin uses the same forecast, solver and outage simulator.
It shows the reference installation and source status for live, cached, stale or
synthetic data. Saved forecasts and simulated reliability describe modeled outcomes.

Telegram linking and PostgreSQL-backed automation can be activated after cloud setup.
The [launch runbook](docs/LAUNCH_RUNBOOK.md) covers configuration, deployment and
verification. Guest mode includes message previews from computed plans.

GridPulse AI is an advisory-first platform for exploring household solar generation, batteries and load shedding in Karachi, Pakistan. Milestone 0 delivers a public reference dashboard backed by a deterministic synthetic household. The API provides system assumptions and half-hour profiles for solar production, fixed demand, grid availability and illustrative tariffs.

The dashboard also solves a 24-hour advisory dispatch using SciPy MILP and HiGHS. Open the reference dashboard, set the reserve, terminal charge and grid policy, then select **Calculate dispatch** to view the battery trajectory, import cost, exports, unserved demand and appliance schedule. All tariff figures are illustrative.

The repository contains two independently runnable applications. Next.js fetches and validates JSON in the browser. FastAPI validates the fixture against strict Pydantic domain models and publishes the contract in OpenAPI. See [Architecture](docs/ARCHITECTURE.md) and [current status](docs/STATUS.md).

## Start locally on Windows

On `/dashboard`, select a planning day and choose **Run analysis**. The default uses
Karachi weather from Open-Meteo, a medium estimated household load and 500 outage scenarios.
The `/what-if` route runs on a copy of your configuration and compares results with a
saved run. The original deterministic planner and standalone forecast refresh live at `/reference`.

| API | Request |
| --- | --- |
| `POST /api/v1/forecast` | Send `{}` for tomorrow's live forecast, aligned weather, estimated loads and provenance. |
| `POST /api/v1/analysis` | Send the same inputs for dispatch, paired risk metrics, scenario outcomes and reserve alternatives. |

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
