import { billFields, type BillKey, type Bill } from "./bills";

export const categories = {
  unknown: "Choose a document type",
  bill: "Electricity bill",
  inverter: "Inverter label",
  battery: "Battery label",
  panel: "Solar panel label",
} as const;
export type Category = keyof typeof categories;
export type PageText = { page: number; text: string; method: "pdf" | "ocr" };
export type Field = {
  value: string;
  originalUnit: string;
  unit: string;
  evidence: string;
  page: number;
  warning?: string;
};
export type Extraction = {
  category: Category;
  fields: Record<string, Field>;
  history: { month: string; units: number; page: number; evidence: string }[];
  warnings: string[];
  methods: PageText["method"][];
};

export const equipmentFields = {
  maker: ["Manufacturer", ""],
  model: ["Model", ""],
  chemistry: ["Battery chemistry", ""],
  nominal_v: ["Nominal voltage", "V"],
  amp_hours: ["Rated capacity", "Ah"],
  nominal_kwh: ["Nominal energy per unit", "kWh"],
  charge_a: ["Maximum charge current", "A"],
  discharge_a: ["Maximum discharge current", "A"],
  charge_kw: ["Documented charge power limit", "kW"],
  discharge_kw: ["Documented discharge power limit", "kW"],
  dod: ["Documented depth of discharge", "%"],
  rated_ac: ["Rated real AC output", "kW"],
  output_v: ["Nominal AC output voltage", "V"],
  max_ac: ["Maximum / surge output", "kW"],
  battery_v: ["Compatible nominal battery voltage", "V"],
  max_pv: ["Maximum PV input power", "kW"],
  output_a: ["Maximum AC output current", "A"],
  pv_a: ["Maximum PV input current", "A"],
  apparent: ["Apparent power", "kVA"],
  inverter_type: ["Inverter type", ""],
  panel_w: ["Rated maximum power", "W"],
  voc: ["Open-circuit voltage", "V"],
  isc: ["Short-circuit current", "A"],
  vmp: ["Maximum power voltage", "V"],
  imp: ["Maximum power current", "A"],
  proc_p: ["Power temperature coefficient", "%/°C"],
  proc_v: ["Voltage temperature coefficient", "%/°C"],
  proc_i: ["Current temperature coefficient", "%/°C"],
} as const;
export const equipmentKeys = {
  battery: [
    "maker",
    "model",
    "chemistry",
    "nominal_v",
    "amp_hours",
    "nominal_kwh",
    "charge_a",
    "discharge_a",
    "charge_kw",
    "discharge_kw",
    "dod",
  ],
  inverter: [
    "maker",
    "model",
    "inverter_type",
    "rated_ac",
    "apparent",
    "output_v",
    "max_ac",
    "battery_v",
    "max_pv",
    "output_a",
    "pv_a",
  ],
  panel: [
    "maker",
    "model",
    "panel_w",
    "voc",
    "isc",
    "vmp",
    "imp",
    "proc_p",
    "proc_v",
    "proc_i",
  ],
} as const;

const electric = /\b(?:k[\s.-]*electric|karachi electric(?: supply)?)\b/i;
const keLayout = (text: string) =>
  /electricity you have used/i.test(text) &&
  /(?:billed amount|bill calculation|13 month usage history)/i.test(text);
const knownProviders = [electric, /\bLESCO\b/i, /\bIESCO\b/i, /\bMEPCO\b/i];
function classify(text: string): Category {
  const signals: Record<Exclude<Category, "unknown">, number> = {
    bill:
      Number(knownProviders.some((re) => re.test(text)) || keLayout(text)) * 3 +
      Number(/bill(?:ing)? month|electricity bill|due date/i.test(text)) * 2 +
      Number(/units consumed|amount payable|previous reading/i.test(text)) * 2,
    inverter:
      Number(/\binverter\b/i.test(text)) * 2 +
      Number(/(?:ac|rated) output|pv input|\bkva\b/i.test(text)) * 2,
    battery:
      Number(/battery|lifepo4|lead.acid/i.test(text)) * 2 +
      Number(/\b\d+(?:\.\d+)?\s*ah\b|discharge current/i.test(text)) * 2,
    panel:
      Number(/photovoltaic|solar (?:panel|module)/i.test(text)) * 2 +
      Number(/\bvoc\b|\bisc\b|\bvmp\b/i.test(text)) * 2,
  };
  const ranked = (Object.keys(signals) as (keyof typeof signals)[]).sort(
    (a, b) => signals[b] - signals[a],
  );
  return signals[ranked[0]] >= 3 && signals[ranked[0]] > signals[ranked[1]]
    ? ranked[0]
    : "unknown";
}
const numeric = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
export function parseNumber(raw: string) {
  const cleaned = raw.trim().replace(/\u2212/g, "-");
  if (!numeric.test(cleaned)) return undefined;
  const number = Number(cleaned.replaceAll(",", ""));
  return Number.isFinite(number) ? number : undefined;
}
const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
function parseDate(input: string, monthOnly = false) {
  const value = input.trim().replace(/^(\d{1,2})(?:st|nd|rd|th)\b/i, "$1");
  const parts = value.match(
    /^(\d{1,2})[\s./-]([a-z]{3,9}|\d{1,2})[\s./-](\d{2}|\d{4})$/i,
  );
  const shorthand = monthOnly
    ? value.match(/^([a-z]{3,9}|\d{1,2})[\s./-]*(\d{2}|\d{4})$/i)
    : null;
  if (monthOnly && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value)) return value;
  if (/^20\d{2}-\d{2}-\d{2}$/.test(value)) {
    return !Number.isNaN(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value
      ? value.slice(0, monthOnly ? 7 : 10)
      : undefined;
  }
  if (!parts && !shorthand) return;
  let y = parts?.[3] ?? shorthand?.[2] ?? "";
  const month = parts?.[2] ?? shorthand?.[1] ?? "";
  if (y.length === 2) y = "20" + y;
  const m = /^\d+$/.test(month)
    ? Number(month)
    : months.indexOf(month.toLowerCase().slice(0, 3)) + 1;
  if (m < 1 || m > 12 || !/^20\d\d$/.test(y)) return;
  const iso = y + "-" + String(m).padStart(2, "0");
  if (monthOnly) return iso;
  const isoDate = iso + "-" + parts![1].padStart(2, "0");
  return parseDate(isoDate);
}

type Definitions = Record<string, string>;
const billRules: Record<BillKey, string> = {
  billing_month: "bill(?:ing)? month|bill for",
  period_start:
    "(?:billing |meter reading )?period (?:start|from)|previous reading date",
  period_end:
    "(?:billing |meter reading )?period (?:end|to)|current reading date",
  due_date: "(?:payment )?due date",
  total_units:
    "(?:total )?(?:electricity |billed )?units consumed|(?:total|billed|consumed) units|units billed",
  peak_units: "peak (?:billed )?units|units \\(?peak\\)?",
  off_peak_units: "off[ -]?peak (?:billed )?units|units \\(?off[ -]?peak\\)?",
  import_units: "(?:grid )?import(?:ed)? (?:energy|units)|units imported",
  export_units: "(?:grid )?export(?:ed)? (?:energy|units)|units exported",
  previous_reading: "previous (?:meter )?reading|prev\\.? (?:meter )?reading",
  current_reading: "(?:current|present) (?:meter )?reading",
  multiplier: "(?:meter )?multiplying factor|mmf|m\\.f\\.",
  tariff_category: "tariff(?: category| code)?",
  sanctioned_kw: "sanctioned load",
  energy_charges: "(?:current )?(?:electricity|energy|variable) charges",
  fixed_charges: "fixed charges",
  taxes: "(?:total )?taxes(?: (?:&|and) duties)?",
  surcharges: "(?:total |additional )?surcharges?",
  fuel_adjustment:
    "fuel (?:cost|charge|price) adjustment|fuel adjustment|fca|fpa",
  arrears: "arrears|previous dues?|outstanding dues?",
  total_payable:
    "total (?:amount )?payable|net payable|amount due|(?:amount )?payable (?:by|within) (?:the )?due date",
};
const keRules: Definitions = {
  ...billRules,
  tariff_category: billRules.tariff_category + "|tariff class",
  total_units: billRules.total_units + "|units charged",
  total_payable:
    billRules.total_payable +
    "|payable within due date|bill amount within due date|amount payable within due date",
};
const equipmentRules: Definitions = {
  maker: "manufacturer|manufactured by|brand",
  model: "model(?: no\\.?| number)?",
  chemistry: "(?:battery )?(?:chemistry|cell type|type)",
  nominal_v: "(?:nominal|rated) (?:battery )?voltage",
  amp_hours: "(?:rated |nominal )?capacity",
  nominal_kwh: "(?:nominal|rated) (?:battery )?(?:energy|capacity)",
  charge_a: "(?:maximum|max\\.?) charge current",
  discharge_a: "(?:maximum|max\\.?) discharge current",
  charge_kw: "(?:maximum|max\\.?|rated) charge (?:power|limit)",
  discharge_kw: "(?:maximum|max\\.?|rated) discharge (?:power|limit)",
  dod: "(?:maximum |max\\.? )?depth of discharge|dod",
  rated_ac:
    "rated (?:ac )?output(?: power)?|nominal (?:ac )?output power|ac output power",
  apparent: "(?:rated )?(?:apparent power|(?:ac )?output(?: power)?)",
  output_v: "(?:nominal |rated )?(?:ac )?output voltage",
  max_ac: "(?:maximum|max\\.?|peak|surge) (?:ac )?(?:output(?: power)?|power)",
  battery_v: "(?:nominal |rated |compatible )?battery(?: input)? voltage",
  max_pv: "(?:maximum|max\\.?) (?:pv|solar)(?: input)? power",
  output_a: "(?:maximum|max\\.?) (?:ac )?output current",
  pv_a: "(?:maximum|max\\.?) (?:pv|solar)(?: input)? current",
  inverter_type: "inverter type|type",
  panel_w:
    "rated (?:maximum )?power|(?:maximum|max\\.?) power(?: \\(?pmax\\)?)?|pmax",
  voc: "open[ -]circuit voltage(?: \\(?voc\\)?)?|voc",
  isc: "short[ -]circuit current(?: \\(?isc\\)?)?|isc",
  vmp: "(?:voltage at maximum power|maximum power voltage)(?: \\(?vmp\\)?)?|vmp",
  imp: "(?:current at maximum power|maximum power current)(?: \\(?imp\\)?)?|imp",
  proc_p:
    "(?:power|pmax) temperature coefficient|temperature coefficient (?:of )?(?:power|pmax)",
  proc_v:
    "(?:voc|voltage) temperature coefficient|temperature coefficient (?:of )?(?:voc|voltage)",
  proc_i:
    "(?:isc|current) temperature coefficient|temperature coefficient (?:of )?(?:isc|current)",
};
const splitLabel = (line: string, label: string) =>
  line
    .match(
      new RegExp(
        "^(?:" + label + ")(?:\\s*\\([^)]{1,12}\\))?(?:\\s*[:=]\\s*|\\s+)(.+)$",
        "i",
      ),
    )?.[1]
    .trim();
const unitAliases: Record<string, string> = {
  kWh: "kwh|units?",
  kW: "kw|w",
  W: "kw|wp?|kwp",
  V: "v(?:ac|dc)?",
  Ah: "a\\s*h",
  A: "a",
  kVA: "kva|va",
  "%": "%",
  "%/°C": "%\\s*/\\s*°?\\s*c",
  PKR: "pkr|rs\\.?",
};

function normalize(raw: string, target: string, requireUnit: boolean) {
  const value = raw
    .trim()
    .replace(/\u00a0/g, " ")
    .replace(/\u2212/g, "-");
  const unitPattern = unitAliases[target];
  const match = value.match(
    new RegExp(
      "^(?:(PKR|Rs\\.?)\\s*)?(\\(?[+\\-]?[0-9OoIlSB][0-9OoIlSB,.]*\\)?)(?:\\s*(" +
        (unitPattern || "(?!)") +
        "))?$",
      "i",
    ),
  );
  if (!match || (requireUnit && !match[3]) || (match[1] && target !== "PKR"))
    return;
  const signed =
    match[2].startsWith("(") && match[2].endsWith(")")
      ? "-" + match[2].slice(1, -1)
      : match[2];
  const number = parseNumber(signed);
  const originalUnit = match[3] || match[1] || "";
  if (number === undefined)
    return {
      value: "",
      originalUnit,
      warning:
        "Check the printed number. The characters or separators are ambiguous.",
    };
  if (
    requireUnit &&
    (target === "%/°C"
      ? Math.abs(number) > 10
      : target === "%"
        ? number < 0 || number > 100
        : number <= 0)
  )
    return;
  const unit = originalUnit.toLowerCase();
  const factor =
    (target === "kW" && unit === "w") || (target === "kVA" && unit === "va")
      ? 0.001
      : target === "W" && unit.startsWith("kw")
        ? 1000
        : 1;
  return {
    value: String(Number((number * factor).toPrecision(12))),
    originalUnit,
  };
}

export function extract(pages: PageText[], selected?: Category): Extraction {
  const joined = pages.map((p) => p.text).join("\n");
  const category = selected || classify(joined);
  const fields: Extraction["fields"] = {};
  const history: Extraction["history"] = [];
  const warnings: string[] = [];
  const methods = [...new Set(pages.map((p) => p.method))];
  const markedProvider = knownProviders.findIndex((re) => re.test(joined));
  const provider = markedProvider < 0 && keLayout(joined) ? 0 : markedProvider;
  const rows = pages.flatMap((p) =>
    p.text
      .split(/\r?\n/)
      .map((row) => ({
        page: p.page,
        cells: row
          .split(/\s{3,}|\t+/)
          .map((value) => value.trim().slice(0, 240))
          .filter(Boolean),
      }))
      .filter((row) => row.cells.length > 0),
  );
  const lines = rows.flatMap(({ page, cells }) =>
    cells.flatMap((text, index) => {
      // Preserve individual cells and the adjacent label/value form used for wide PDF tables.
      const next = cells[index + 1];
      return [
        { page, text },
        ...(next && /^(?:\d|[+(−-]|rs\.?|pkr\b)/i.test(next)
          ? [{ page, text: text + " : " + next }]
          : []),
      ];
    }),
  );
  const ke = provider === 0;
  const rules: Definitions =
    category === "bill" ? (ke ? keRules : billRules) : equipmentRules;
  function add(
    key: string,
    candidate: Pick<Field, "value" | "originalUnit" | "warning">,
    unit: string,
    page: number,
    evidence: string,
  ) {
    const field = fields[key];
    if (!field) fields[key] = { ...candidate, unit, page, evidence };
    else if (field.value !== candidate.value) {
      field.value = "";
      field.warning =
        "Different values were found for this label. Verify the correct value on the document.";
      field.evidence = (field.evidence + " / " + evidence).slice(0, 320);
    }
  }
  if (category === "bill") {
    if (provider >= 0) {
      const line =
        lines.find((l) => knownProviders[provider].test(l.text)) ??
        lines.find((l) => /electricity you have used/i.test(l.text))!;
      add(
        "provider",
        {
          value: ["K-Electric", "LESCO", "IESCO", "MEPCO"][provider],
          originalUnit: "",
        },
        "",
        line.page,
        line.text,
      );
    }
    if (!ke)
      warnings.push(
        "Generic bill extraction. Verify this provider’s field labels and totals.",
      );
    if (ke) {
      const aligned: Partial<Record<BillKey, RegExp>> = {
        due_date: /^due date\b/i,
        total_units: /^(?:units\s*\(kwh\)|current month\b)/i,
        previous_reading: /^previous(?: meter)? reading$/i,
        current_reading: /^(?:current|present)(?: meter)? reading$/i,
        arrears: /^previous dues?\b/i,
        total_payable: /^amount due\b/i,
      };
      for (const [index, row] of rows.entries()) {
        const next = rows[index + 1];
        if (
          !next ||
          next.page !== row.page ||
          next.cells.length !== row.cells.length
        )
          continue;
        for (const [key, pattern] of Object.entries(aligned) as [
          BillKey,
          RegExp,
        ][]) {
          const column = row.cells.findIndex((cell) => pattern.test(cell));
          if (column < 0) continue;
          const original = next.cells[column];
          const value =
            key === "total_units" ? original.split(/\s*=\s*/)[0] : original;
          if (key === "due_date") {
            const date = parseDate(value);
            if (date)
              add(
                key,
                { value: date, originalUnit: "" },
                "",
                row.page,
                row.cells[column] + " · " + original,
              );
          } else {
            const [, unit] = billFields[key];
            const candidate = normalize(value, unit, false);
            if (candidate)
              add(
                key,
                candidate,
                unit,
                row.page,
                row.cells[column] + " · " + original,
              );
          }
        }
      }
    }
    for (const { page, text } of lines) {
      const period = splitLabel(text, "billing period");
      const dates = period?.split(/\s+(?:to|–|—|-)\s+/i);
      if (dates?.length === 2) {
        const from = parseDate(dates[0]),
          to = parseDate(dates[1]);
        if (from && to) {
          add(
            "period_start",
            { value: from, originalUnit: "" },
            "",
            page,
            text,
          );
          add("period_end", { value: to, originalUnit: "" }, "", page, text);
        }
      }
      const row = text.match(
        /^(?:usage|consumption|history)?\s*([A-Za-z]{3,9}[- /]?\d{2,4}|20\d{2}-\d{2})\s*[:=]?\s+([\d,.]+)\s*(?:kwh|units?)?$/i,
      );
      if (row) {
        const month = parseDate(row[1], true),
          units = parseNumber(row[2]);
        if (month && units != null && history.length < 13)
          history.push({ month, units, page, evidence: text });
      }
    }
  }
  if (category === "unknown")
    warnings.push(
      "Document type is unclear. Choose a category or enter details manually.",
    );
  const keys =
    category === "bill"
      ? Object.keys(billRules)
      : category === "unknown"
        ? []
        : equipmentKeys[category];
  for (const key of keys) {
    const unit = (
      category === "bill"
        ? billFields[key as BillKey]
        : equipmentFields[key as keyof typeof equipmentFields]
    )[1];
    const dateKey = /^(?:billing_month|period_start|period_end|due_date)$/.test(
      key,
    );
    for (const { text, page } of lines) {
      const value = splitLabel(text, rules[key]);
      if (!value) continue;
      if (dateKey) {
        const dateValue =
          key === "billing_month"
            ? value.split(/\s+issue date\b/i)[0].trim()
            : value;
        const parsed = parseDate(dateValue, key === "billing_month");
        add(
          key,
          {
            value: parsed ?? "",
            originalUnit: "",
            warning: parsed ? undefined : "Check this date on the document.",
          },
          unit,
          page,
          text,
        );
      } else if (unit || key === "multiplier") {
        const parsed = normalize(
          value,
          unit,
          category !== "bill" || key === "sanctioned_kw",
        );
        if (parsed) add(key, parsed, unit, page, text);
      } else {
        const cleaned = value.trim().toUpperCase();
        const parsed =
          key === "tariff_category" &&
          !/^[A-Z][A-Z0-9()/ -]{0,19}$/.test(cleaned)
            ? ""
            : value.slice(0, 60);
        add(
          key,
          {
            value: parsed,
            originalUnit: "",
            warning: parsed ? undefined : "Check the printed tariff code.",
          },
          unit,
          page,
          text,
        );
      }
    }
  }
  const explicitHistory = new Map<string, typeof history>();
  for (const row of history)
    explicitHistory.set(row.month, [
      ...(explicitHistory.get(row.month) ?? []),
      row,
    ]);
  const usableHistory = [...explicitHistory.values()].flatMap((rows) => {
    if (rows.some((row) => row.units !== rows[0].units)) {
      warnings.push(
        "Conflicting printed usage for " +
          rows[0].month +
          ". Verify it manually.",
      );
      return [];
    }
    return !fields.billing_month?.value ||
      rows[0].month < fields.billing_month.value
      ? [rows[0]]
      : [];
  });
  if (
    category !== "unknown" &&
    !Object.values(fields).some((field) => field.value)
  )
    warnings.push(
      "No clear values found. Try a sharper photo, rotate it or enter the fields manually.",
    );
  if (methods.includes("ocr"))
    warnings.push(
      "Photo recognition can misread digits. Compare every value with the document.",
    );
  return { category, fields, history: usableHistory, warnings, methods };
}

export function billDraft(
  values: Record<string, string>,
  options: Pick<Bill, "source" | "installation_id" | "printed_history">,
) {
  const fields = Object.entries(billFields).map(([key, [, unit]]) => {
    const value = values[key]?.trim();
    const number = unit || key === "multiplier";
    return [
      key,
      !value
        ? null
        : number
          ? (parseNumber(value) ?? "invalid")
          : value.toUpperCase(),
    ];
  });
  return {
    ...Object.fromEntries(fields),
    ...options,
    billing_month: values.billing_month?.trim(),
    provider: values.provider || "Other",
    currency: "PKR",
  };
}
