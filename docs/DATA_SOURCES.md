# Data sources and provenance

## Current fixture

The canonical source is `services/api/src/gridpulse/simulation/reference.py`. It uses a fixed Karachi day, deterministic NumPy formulas and rounded interval powers. It uses no random seed because it draws no random values. Coordinates represent Karachi at city scale. System capacities, appliance windows, essential loads, daylight, grid unavailability and tariff figures are illustrative assumptions created for this repository.

The synthetic tariff denominates prices in PKR per kWh, assumes a peak window from 18:00 to 22:00 local time and has no export compensation. Its scenario effective date is June 15, 2025. The values are unverified and carry no connection to current bills or approved rates. The API marks this provenance in its tariff object.

## Weather and measured generation

Open-Meteo Forecast API now provides hourly air temperature, cloud cover, wind speed
in m/s, GHI, DNI, diffuse horizontal irradiance and global tilted irradiance. GridPulse
requests the selected date through the following midnight, records retrieval time and
keeps a bounded cache per process. The dashboard credits Open-Meteo. Forecast model
updates can change repeat analyses of the same future day. [API conventions](https://open-meteo.com/en/docs).

For future residual modeling, candidate measurements include consented local inverter
exports and licensed PVDAQ system-level AC production with equipment metadata. Match
forecast issue times to meter intervals, flag outages and missing samples, train on
earlier dates and hold out later dates and sites. Compare against the same pvlib model
using MAE and bias by horizon. Karachi transferability requires local evaluation.
[PVDAQ public datasets](https://data.openei.org/submissions/4568).

## Future inputs

| Input | Candidate and requirements |
| --- | --- |
| Historical weather | For later evaluation, preserve forecast vintages, coordinates, issue times and weather model metadata. Confirm terms and attribution before deployment. |
| Tariffs | Applicable K-Electric and NEPRA schedules and supporting notifications. Verify billing category, effective dates, peak windows, taxes, adjustments and export rules. Record a source and verification date for every adopted value. |
| Solar measurements | Consented household inverter or meter exports, or an appropriately licensed measured dataset. Record permissions, calibration, temporal coverage and suitability for Karachi. |
| Load and outages | Consented meter traces and outage logs, with documented gaps and reporting bias. Keep address-level and identifying data out of public fixtures. |

The free Open-Meteo endpoint has non-commercial terms, attribution obligations and usage limits. Revalidate terms and licensing before collecting or redistributing source data or deploying the integration. [Open-Meteo terms](https://open-meteo.com/en/terms).

For real data, record retrieval date, license, schema, timezone, resolution, quality flags, transform history and reproducible version identifiers. Store bulk or sensitive inputs outside Git.
