export const karachiTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi",
  hour: "2-digit",
  minute: "2-digit",
});

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function karachiDay(date = new Date()) {
  return dayFormatter.format(date);
}

export function timeOf(value: string) {
  return karachiTime.format(new Date(value));
}

export function endOf(value: string) {
  const end = karachiTime.format(new Date(Date.parse(value) + 1_800_000));
  return end === "00:00" ? "24:00" : end;
}

export function formatRuntime(hours: number) {
  const minutes = Math.round(hours * 60);
  const wholeHours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  if (!wholeHours) return remaining + " min";
  return wholeHours + " hr" + (remaining ? " " + remaining + " min" : "");
}

export function planDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

export const power = (n: number) => n.toFixed(2) + " kW";
export const energy = (n: number) =>
  n > 0 && n < 0.01
    ? "<0.01 kWh"
    : n.toFixed(n !== 0 && n < 1 ? 2 : 1) + " kWh";
export const percent = (n: number) => (n * 100).toFixed(0) + "%";
export const money = (n: number, currency = "PKR") =>
  currency + " " + n.toFixed(0);
export const meaningful = (n: number) => n > 0.005;
