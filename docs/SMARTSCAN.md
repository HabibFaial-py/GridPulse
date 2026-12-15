# SmartScan and electricity bills

Scan from **My Home**, onboarding or **Electricity bills** in the workspace.
Energy Copilot links to these tools. A scan can fill part of an existing setup
draft, and confirmed bill records can be reopened and corrected. The scanner
never saves a household or schedules a plan. The existing setup form still
requires the user to save or create a plan.

## Supported documents

- PDF, JPEG, PNG and still WebP. Up to 10 MiB, five PDF pages, 32 MP per source
  photo and 4 MP per OCR canvas. Preview resolution is lower. OCR has a
  90-second browser deadline. Phone photos follow their encoded orientation,
  with manual rotation, cropping and contrast controls for image recognition.
- K-Electric is the primary parser. It supports recognizable labels and certain
  aligned summary and meter layouts. See [K-Electric's bill explanation](https://ke.com.pk/know-your-bill/).
  LESCO, IESCO and MEPCO can be tagged by recognizable provider names and use
  the generic parser. Use manual review for unfamiliar layouts.
- Bill fields include the provider, billing month, period and due dates, meter
  readings and multiplier, billed/peak/off-peak/import/export units, tariff code,
  sanctioned load, energy charges, fixed charges, taxes, surcharges, fuel
  adjustment, arrears, on-time payable amount and identifiable prior usage rows.
  Peak and off-peak totals, readings and multipliers receive consistency warnings.
- Equipment fields cover labelled manufacturer, model, battery chemistry,
  voltage, Ah, nominal energy, charge and discharge ratings and depth of
  discharge. Inverter review separates AC kW, kVA, surge, AC voltage, battery
  voltage and PV input ratings. Panel review includes W, Voc, Isc, Vmp, Imp
  and labelled temperature coefficients in percent per degree Celsius.

Recognition is heuristic. The browser highlights conflicting readings,
unreadable numeric characters and missing context. It leaves the editable
field blank when a value cannot be resolved. Review uses the original unit
and page evidence where available. Dense bills, bilingual or noisy scans,
unlabelled tokens, charts without explicit month/value pairs, complex
net-metering registers and multiple currency layouts can need manual entry.
The shipped OCR model reads English labels and numerals. SmartScan does not
verify a tariff, equipment design or installation.

## Privacy and lifecycle

The browser validates file signatures and image sizes before decoding.
PDF.js reads text first and renders image-only or text-sparse pages in sequence.
It does not open attachments, annotations or document scripts. Tesseract.js
reads the bounded canvas. A single OCR worker handles recognition in a scan.
Preview and scan can be cancelled. Workers, canvases, source references and
preview object URLs are cleared as the operation or interface ends. The
review only shows relevant excerpts locally.

Both recognition libraries and workers are lazy-loaded. npm locks PDF.js
and Tesseract.js. The build copies workers, fonts, CMaps and checksummed
English data into the same-origin static directory. Worker response policies
limit requests to the application origin. The English data is vendored from
[tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/releases/tag/4.1.0)
under Apache 2.0. No OCR server, analytics connector or Gemini call is used.
Raw OCR content and original documents do not go to the API.

## Storage and metrics

Guest mode stores up to 24 reviewed records in the current browser and allows
deletion. Account mode uses Next.js's authenticated proxy and the
`/api/v1/account/bills` FastAPI routes. Pydantic rejects unknown input fields,
bad dates, invalid monetary/energy values and invalid historical entries.
Supabase RLS limits reads, updates and deletes to the owner. The composite
foreign key checks installation ownership, and the unique key prevents two
bills for the same provider, month and installation (including unassigned).
Deleting a household removes its linked bills. Deleting an account cascades
to all its bills. No raw document, OCR evidence, address, name or consumer
identifier is stored. Billing month, validated tariff codes, consumption,
monetary fields and normalized usage history are retained.

The trend groups bills by provider and installation. Month-over-month change
requires adjacent saved billing months. Average monthly use uses saved bills,
and daily average uses the elapsed days between readings. Printed history can
fill gaps on the chart. The bill amount divided by units is effective billed
expenditure, which can include taxes, adjustments and arrears. It cannot prove
savings and does not change the planning tariff.

## Planning

- For confirmed whole-home electricity use, convert the bill to a 30-day
  equivalent with `billed kWh × 30 ÷ elapsed days`. Only apply when the user
  confirms the bill covers total consumption and the review finds no visible
  net-metering data. V2.1 scales its PRECON population shape with the existing
  `monthly_kwh` field and falls back to the manual estimator as usual. The
  bill does not inform the half-hour shape and does not train a model.
- Battery options use printed nominal kWh or `V × Ah / 1000` from a single
  unit. The user confirms installed quantity and identical units where needed.
  Depth of discharge and amp ratings remain evidence. Continuous system kW
  limits require separate confirmation. Existing efficiencies and charge
  bounds remain editable assumptions.
- Panel W × confirmed count yields nominal DC kWp. Rated real inverter AC kW
  sets the planner’s output limit. Apparent power, PV capacity and surge ratings
  stay distinct. A verified PV cap can flag a conflicting array size during
  the current setup session. The capacity is not a wiring recommendation.
- Configuration is checked by FastAPI before filling the draft. Private
  documents, history, bill-derived metrics and scanner state never enter
  Energy Copilot.

## Release checks

Deploy the static web assets through `npm run build`. Review and apply
`20261213000200_gridpulse_electricity_bills.sql` on staging before enabling
account bill storage. Exercise two separate authenticated accounts, CRUD,
duplicates, account deletion and cross-installation rejection. The migration
can be tested locally with PostgreSQL. Existing environment variables are
sufficient. Guest bill history can be used independently of Supabase.
