/* Synthetic browser fixtures. Run with PLAYWRIGHT_MODULE and CHROME_PATH if needed. */
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(join(process.env.PLAYWRIGHT_MODULE, "index.mjs")).href
    : "playwright"
);
const __dirname = import.meta.dirname;
const bill = [
  "K-Electric Electricity Bill",
  "Billing Month: Dec-2026",
  "Billing Period: 01-Nov-2026 to 01-Dec-2026",
  "Due Date: 22-Dec-2026",
  "Units Consumed: 212",
  "Peak Units: 42",
  "Off Peak Units: 170",
  "Previous Meter Reading: 1,000.25",
  "Current Meter Reading: 1,106.25",
  "MMF: 2",
  "Tariff Category: A-1",
  "Sanctioned Load: 5 kW",
  "Electricity Charges: PKR 10,000.50",
  "Fixed Charges: 500.00",
  "Taxes and Duties: 1,740.00",
  "Fuel Charge Adjustment: (125.00)",
  "Previous Due: 800.00",
  "Payable Within Due Date: PKR 12,915.50",
  "Payable After Due Date: PKR 13,611.00",
  "Import Units: 250",
  "Export Units: 38",
  "Nov-2026 198 kWh",
  "Oct-2026 226 kWh",
];
const fixtures = {
  "bill-scan": bill,
  battery: [
    "Battery label",
    "Manufacturer: Example Storage",
    "Model: GP-51",
    "Chemistry: LiFePO4",
    "Nominal voltage: 51.2 V",
    "Rated capacity: 100 Ah",
    "Maximum charge current: 50 A",
    "Maximum discharge current: 100 A",
    "Depth of discharge: 80 %",
  ],
  inverter: [
    "Hybrid inverter",
    "Manufacturer: Example Electric",
    "Model: GP-AC5",
    "Inverter type: Hybrid",
    "Rated AC output: 5000 W",
    "Rated apparent power: 6 kVA",
    "Nominal output voltage: 230 V",
    "Maximum AC output: 6 kW",
    "Battery voltage: 48 V",
    "Maximum PV input power: 8 kW",
    "Maximum AC output current: 25 A",
    "Maximum PV input current: 18 A",
  ],
  panel: [
    "Photovoltaic module",
    "Manufacturer: Example Solar",
    "Model: GP-550",
    "Pmax: 550 W",
    "Voc: 49.8 V",
    "Isc: 14.1 A",
    "Vmp: 41.9 V",
    "Imp: 13.1 A",
    "Pmax temperature coefficient: -0.34 %/C",
  ],
  unclear: ["Product label", "Ref: ---"],
};

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 940, height: 1050 },
      deviceScaleFactor: 1,
    });
    const html = (lines) =>
      "<style>body{font:24px Arial;margin:24px;color:#171d26;background:#fff}h1{font-size:30px;margin:0 0 14px;}p{margin:0;padding:3px 0}main{padding:16px 24px;border:2px solid #59715a;}footer{font-size:16px;margin-top:15px}</style><main><h1>" +
      lines[0] +
      "</h1>" +
      lines
        .slice(1)
        .map((line) => "<p>" + line + "</p>")
        .join("") +
      "</main><footer>Fictional evaluation document</footer>";
    await page.setContent(html(bill));
    await page.pdf({
      path: join(__dirname, "bill-digital.pdf"),
      format: "A4",
      scale: 0.8,
    });
    for (const [name, lines] of Object.entries(fixtures)) {
      await page.setContent(html(lines));
      await page
        .locator("main")
        .screenshot({ path: join(__dirname, name + ".png") });
    }
    const image = readFileSync(join(__dirname, "bill-scan.png")).toString(
      "base64",
    );
    await page.setContent(
      '<style>body{margin:12px}img{width:100%}</style><img src="data:image/png;base64,' +
        image +
        '">',
    );
    await page.pdf({
      path: join(__dirname, "bill-scanned.pdf"),
      format: "A4",
      scale: 0.9,
    });
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
