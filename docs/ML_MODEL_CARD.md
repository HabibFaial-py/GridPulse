# Household demand · V2.1

**Intended use.** An optional planning reference for homes without measured
history. The default stays manual. Actual consumption, outages, comfort and
site-specific savings cannot be established from these estimates.

## Data and rights

Retrieved 13 December 2026. [Open Data Pakistan](https://www.opendata.com.pk/dataset/precon-pakistan-residential-electricity-consumption-dataset)
lists [LUMS PRECON](https://web.lums.edu.pk/~eig/precon.html) under
[CC0](https://creativecommons.org/publicdomain/zero/1.0/), permitting reuse,
adaptation and redistribution, including commercial use, within the rights
dedicated. This review verified the portal label. The app ships only a
derived statistical profile. PRECON publishes 42 homes. The portal has four
RAR bundles, including overlapping labels at house 31. We used the first
three with distinct members 1–31 plus metadata.csv. The metadata lists
residents, building, floors and appliance counts. It lacks a per-home city
field, so city is unspecified. Exact resource URLs are in [download.py](../ml/download.py).

[LUMS REWD-P](https://lei.lums.edu.pk/datasets/residential-energy-and-weather-data-pakistan.html)
describes 60 homes. The linked table and workbook cover 59. The table maps
1–10 Lahore, 11–20 Multan, 21–30 Peshawar, 31–40 Karachi, 41–50 Islamabad
and 51–59 Skardu. The workbook confirms Karachi for 31–40 and includes
occupants, tenure, building and equipment attributes. The provider describes
open data but we could not establish explicit artifact redistribution terms.
Keep this experiment local and obtain permission before release. The packaged
profile contains only PRECON-derived data.

## Quality and features

Both sources supply whole-home kW at one-minute spacing. Assume each sample
represents the following minute of local Asia/Karachi time. Consume only
PRECON `Date_Time` / `Usage_kW` and REWD-P `datetime` / `Usage (kW)`.
Read date-only midnight entries as 00:00. Discard malformed times, duplicate
minutes, nonfinite or negative readings and zeros. Keep only 48 complete
30-minute bins per day. Average power multiplied by 0.5 must equal summed
minute kW divided by 60 over retained days. Appliance circuits stay separate
from the meter target. Full days with zeros can reflect cuts or recording
problems. PRECON house 24 alone has 143,921 zero minutes. Their cause is
unknown. Filtering these days can bias the retained sample toward higher use.
Small positive readings and provider imputations may still remain.

| Local subset | Period | Minutes | Invalid | Zeros | Full days kept |
| --- | --- | ---: | ---: | ---: | ---: |
| PRECON 1–31 | Jan 2018–May 2019 | 16,205,760 | 0 | 489,187 | 10,855 |
| REWD-P 31–36 | Nov 1 2023–Oct 30 2024 | 3,153,600 | 9,093 | 117 | 2,176 |

No duplicate timestamps or interior missing minute labels were found.
Most PRECON files start June 1 2018. House 1 starts July 15, house 6
November 14, and house 30 spans January 1 2018 to May 29 2019.
The Karachi weather CSV has 12,456 hourly records from July 1 2023 through
November 30 2024. It includes temperature, humidity, dew, precipitation, wind,
pressure, radiation, solar energy and UV. Match each retained half-hour to its
local hour. Treat temperature as °C and humidity as percent based on ranges.
An exploratory boost using observed temperature, humidity and cooling above
24°C had 1.044 kW test MAE. This retrospective check uses realized weather.
We found no archived forecast vintages in the source files. The demand model
uses no future weather. Open-Meteo still powers the separate PV estimate.

## Evaluation

Predict 48 slots together at local midnight. Calendar models use sine/cosine
of time, its second harmonic, cyclical month and weekend. Training uses seed
42, training-only scaling for ridge, a 32-tree forest and histogram boosting.
IDs group splits and lag joins only. Calendar candidate predictions are
exported on the full month × day type × slot grid in candidates.npz.
A first pilot used PRECON 1–10. In the expanded development run on 1–20,
absolute-loss boosting won February–March validation but missed badly on
11–20 in April–May (0.933 kW MAE versus 0.682 for the median). We froze the
median before evaluating houses 21–31. These dates were seen in development
on other homes. The final comparison measures transfer to unseen homes with
later observations than fitting and calibration. It cannot establish transfer
to wholly unseen seasons or future years.

- PRECON fitting uses houses 1–6 through January 2019 (55,872 half-hours).
  Validation and residual calibration use 7–20 in February–March (38,784).
  Test uses 21–31 in April–May (32,064 across 668 days).
- Karachi fitting uses 31–34 through June 2024 (46,512). Validation uses
  house 35 in July–August (2,976). Test uses house 36 in September–October
  (2,880). The mean won validation. This is one test household.

PRECON errors below use unscaled profiles. WAPE divides summed absolute error
by total measured load. Daily and peak columns are mean absolute errors of
each day's integrated kWh and maximum half-hour kW respectively.

| Method | Validation MAE | Test MAE kW | RMSE kW | WAPE | Daily kWh | Peak kW |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Slot mean | 1.012 | 0.745 | 0.881 | 82.3% | 14.29 | 1.124 |
| Weekday/weekend mean | 1.013 | 0.745 | 0.881 | 82.3% | 14.30 | 1.124 |
| Slot median | 0.660 | 0.558 | 0.781 | 61.6% | 10.34 | 1.285 |
| Ridge | 0.749 | 1.073 | 1.184 | 118.7% | 22.83 | 1.042 |
| Forest | 0.451 | 0.789 | 1.006 | 87.3% | 15.71 | 1.003 |
| Boosting | 0.465 | 0.804 | 1.033 | 88.8% | 16.14 | 1.031 |
| Absolute-loss boosting | 0.373 | 0.813 | 0.967 | 89.9% | 15.98 | 0.994 |

Median MAE varied from 0.308 to 0.819 kW by house and rose from 0.465 in
April to 0.647 in May. In Karachi the mean scored 0.362 MAE, 0.423 RMSE,
55.2% WAPE, 7.63 daily kWh error and 0.210 peak kW error. Other MAEs were
0.363 weekday/weekend, 0.989 ridge, 0.805 forest and 0.882 boost.
Neither sample supports a nationwide accuracy claim.

**With history.** Replay the previous day's profile at midnight. On comparable
test dates with exact one- and seven-day lags, previous day, previous week and
lagged ridge achieved MAE of 0.396, 0.445 and 0.406 kW on PRECON (31,872
slots), and 0.225, 0.244 and 0.247 in Karachi (2,880). The previous-day
baseline is available offline through `forecasting.replay.previous_day`.
Use `replay_day` for repeated historical dispatch with explicit equipment,
load budgets and optional archived weather. Saved household plans are estimates
and never substitute for meter history.

## Runtime contract

POST `/api/v1/forecast` or `/api/v1/analysis` with
`{"load":{"method":"smart","monthly_kwh":600}}`. The optional total scales
the typical pattern to a 30-day average. This user adjustment has no measured
accuracy claim. Exclude grid-only bills. The raw Smart shape is the same each
day. The API returns the local date, 48 powers, kWh, peak kW, version and
source under `demand` on forecasts or `forecast.demand` on analyses.
Signed validation residuals at the 10th and 90th percentiles by slot form a
nonnegative range around the estimate. Observed coverage was only 67.3% for
PRECON and 29.4% for Karachi. These are exploratory ranges. Monte Carlo
retains its existing uncertainty inputs.

Reserve user-specified essential demand and flexible runtime energy first.
Allocate the remaining daily kWh proportionally to positive predicted demand
above essential power. The optimizer places flexible loads once, so the
scheduled peak can differ from the initial whole-home estimate. A failed
artifact check or insufficient budget returns the manual profile, an explicit
fallback flag and an explanation. Manual series exclude scheduled appliances.

The API loads the packaged 2,333-byte PRECON JSON once per process with
schema, shape and range checks. No training dependencies are installed on the
server. Local Windows Python 3.12 measured 184 µs median per warm profile
including allocation and 13,511 bytes of peak traced allocations on first
use. These measurements exclude process startup and the optimizer. Render
memory under production traffic remains unmeasured.

## Reproduce on Windows

Run from the repository root with Python 3.12, uv and the Windows libarchive
tar executable supporting RAR. Select a data directory outside Git with
adequate room for the isolated environment, cache and downloads.

```powershell
$work = 'D:\GridPulse-ML'
$env:UV_PROJECT_ENVIRONMENT = "$work\venv"
$env:UV_CACHE_DIR = "$work\uv-cache"
uv sync --project ml --locked --python 3.12
foreach ($source in 'precon','karachi') {
  & "$work\venv\Scripts\python.exe" ml/download.py $work $source
  & "$work\venv\Scripts\python.exe" ml/prepare.py $work $source
  & "$work\venv\Scripts\python.exe" ml/train.py $work $source
}
Get-FileHash "$work\precon\demand.json"
Get-FileHash services/api/src/gridpulse/forecasting/demand.json
services/api/.venv/Scripts/python.exe ml/benchmark.py
```

Each dataset directory contains quality.json, profiles.csv, metrics.json,
candidates.npz and demand.json. Source hashes are recorded in quality.json.
If downloads fail, use the exact FILES entries in download.py and place files
under `$work\raw` with their original names. The PRECON export matched the
packaged file byte for byte on repeated training. Review new data, licensing,
schema and scores before replacing the packaged file.
