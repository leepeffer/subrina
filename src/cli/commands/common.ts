import type { Period } from "../../types";

export function requiredStringOption(
  options: Record<string, string | boolean>,
  key: string
): string {
  const value = options[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing required option --${key}`);
  }
  return value.trim();
}

export function optionalStringOption(
  options: Record<string, string | boolean>,
  key: string
): string | undefined {
  const value = options[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

export function parsePeriods(raw: string): Period[] {
  const parts = raw.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new Error("Periods must be a comma-separated list, e.g. 1,2");
  }

  const parsed = Array.from(
    new Set(
      parts.map((part) => {
        const period = Number(part);
        if (!Number.isInteger(period) || period < 1 || period > 24) {
          throw new Error(`Invalid period "${part}". Expected values 1-24.`);
        }
        return period as Period;
      })
    )
  ).sort((a, b) => a - b);

  return parsed;
}
