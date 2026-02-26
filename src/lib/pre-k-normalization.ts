import type { DayOfWeek, Period, ScheduleProfileId } from "@/types";

const DAY_KEYS: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

export interface PreKDayCell {
  status: "BUSY" | "AVAILABLE" | "HYBRID";
  class_name?: string | null;
}

export interface PreKPeriodRow {
  period: number;
  monday: PreKDayCell;
  tuesday: PreKDayCell;
  wednesday: PreKDayCell;
  thursday: PreKDayCell;
  friday: PreKDayCell;
}

function normalizeClassName(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function combineClassNames(
  left: string | null | undefined,
  right: string | null | undefined
): string | null {
  const a = normalizeClassName(left);
  const b = normalizeClassName(right);
  if (!a) return b;
  if (!b) return a;
  if (a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0) {
    return a;
  }
  return `${a} + ${b}`;
}

function statusRank(status: PreKDayCell["status"]): number {
  if (status === "BUSY") return 3;
  if (status === "HYBRID") return 2;
  return 1;
}

function normalizeDayCell(cell: PreKDayCell): PreKDayCell {
  return {
    status: cell.status,
    class_name: normalizeClassName(cell.class_name),
  };
}

function mergeDayCell(left: PreKDayCell, right: PreKDayCell): PreKDayCell {
  const leftNormalized = normalizeDayCell(left);
  const rightNormalized = normalizeDayCell(right);
  const status =
    statusRank(leftNormalized.status) >= statusRank(rightNormalized.status)
      ? leftNormalized.status
      : rightNormalized.status;

  return {
    status,
    class_name: combineClassNames(
      leftNormalized.class_name,
      rightNormalized.class_name
    ),
  };
}

export function normalizePreKPeriodNumber(period: number): number {
  return period === 17 ? 16 : period;
}

export function normalizePeriodListForProfile(
  profileId: ScheduleProfileId | string | undefined,
  periods: Period[]
): Period[] {
  const normalized = periods
    .filter(
      (period): period is Period =>
        typeof period === "number" &&
        Number.isInteger(period) &&
        period >= 1 &&
        period <= 24
    )
    .map((period) =>
      profileId === "pre_k"
        ? (normalizePreKPeriodNumber(period) as Period)
        : period
    );

  return [...new Set(normalized)].sort((a, b) => a - b) as Period[];
}

export function normalizePreKPeriodRows(periodRows: PreKPeriodRow[]): PreKPeriodRow[] {
  const mergedByPeriod = new Map<number, PreKPeriodRow>();

  for (const periodRow of periodRows) {
    const normalizedPeriod = normalizePreKPeriodNumber(periodRow.period);
    const normalizedRow: PreKPeriodRow = {
      period: normalizedPeriod,
      monday: normalizeDayCell(periodRow.monday),
      tuesday: normalizeDayCell(periodRow.tuesday),
      wednesday: normalizeDayCell(periodRow.wednesday),
      thursday: normalizeDayCell(periodRow.thursday),
      friday: normalizeDayCell(periodRow.friday),
    };
    const existing = mergedByPeriod.get(normalizedPeriod);

    if (!existing) {
      mergedByPeriod.set(normalizedPeriod, normalizedRow);
      continue;
    }

    const mergedRow: PreKPeriodRow = {
      period: normalizedPeriod,
      monday: existing.monday,
      tuesday: existing.tuesday,
      wednesday: existing.wednesday,
      thursday: existing.thursday,
      friday: existing.friday,
    };

    DAY_KEYS.forEach((day) => {
      mergedRow[day] = mergeDayCell(existing[day], normalizedRow[day]);
    });

    mergedByPeriod.set(normalizedPeriod, mergedRow);
  }

  return [...mergedByPeriod.values()].sort((a, b) => a.period - b.period);
}
