export type BackupEstimate =
  | { kind: "invalid" }
  | { kind: "overload" }
  | { kind: "ready"; hours: number; usable: number };

export function estimateManualBackup(input: {
  capacity: number; charge: number; reserve: number; efficiency: number;
  inverter: number; discharge: number; load: number;
}): BackupEstimate {
  const { capacity, charge, reserve, efficiency, inverter, discharge, load } = input;
  if (Object.values(input).some((value) => !Number.isFinite(value)) ||
      capacity < 0.1 || capacity > 250 || charge < 0 || charge > 100 ||
      reserve < 0 || reserve > 99 || charge < reserve ||
      efficiency < 1 || efficiency > 100 ||
      inverter < 0.01 || inverter > 100 || discharge < 0.01 || discharge > 100 ||
      load < 0.01 || load > 100) return { kind: "invalid" };
  if (load > Math.min(inverter, discharge) + 1e-8) return { kind: "overload" };
  const usable = capacity * (charge - reserve) / 100 * efficiency / 100;
  return { kind: "ready", usable, hours: usable / load };
}
