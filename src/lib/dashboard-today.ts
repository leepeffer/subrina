import { isSchoolDay } from "@/lib/dates";
import type { Absence, Period, SemesterConfig } from "@/types";

export type TodayPeriodStatus = "green" | "amber" | "red" | "muted";

export interface TodayPeriodAbsenceItem {
  id: string;
  teacherName: string;
  subjectNeeded: string;
  isCovered: boolean;
}

export interface TodayPeriodSummary {
  period: Period;
  periodLabel: string;
  periodTime: string | null;
  status: TodayPeriodStatus;
  absenceCount: number;
  uncoveredCount: number;
  absences: TodayPeriodAbsenceItem[];
}

export interface TodayPeriodCalendarData {
  isNonSchoolDay: boolean;
  periods: TodayPeriodSummary[];
}

function getOrdinalPeriodLabel(period: Period): string {
  if (period === 1) return "1st Period";
  if (period === 2) return "2nd Period";
  if (period === 3) return "3rd Period";
  return `${period}th Period`;
}

export function isPeriodCovered(absence: Absence, period: Period): boolean {
  return absence.assignments.some(
    (assignment) =>
      assignment.status !== "cancelled" && assignment.periods.includes(period)
  );
}

export function buildTodayPeriodSummaries(
  dayAbsences: Absence[],
  semester: SemesterConfig | null,
  dateStr: string
): TodayPeriodCalendarData {
  const isNonSchoolDay = semester ? !isSchoolDay(dateStr, semester) : false;
  const maxConfigured = Math.max(1, semester?.periodsPerDay ?? 8);
  const maxUsed = dayAbsences.reduce((max, absence) => {
    const periodMax = Math.max(...absence.periods, 0);
    return Math.max(max, periodMax);
  }, 0);
  const periodCount = Math.max(maxConfigured, maxUsed);
  const periodNumbers = Array.from({ length: periodCount }, (_, i) => (i + 1) as Period);

  const periods = periodNumbers.map((period) => {
    const periodAbsences = dayAbsences.filter((absence) =>
      absence.periods.includes(period)
    );

    const absences = periodAbsences.map((absence) => ({
      id: absence.id,
      teacherName: absence.teacherName,
      subjectNeeded: absence.subjectNeeded,
      isCovered: isPeriodCovered(absence, period),
    }));

    const uncoveredCount = absences.filter((absence) => !absence.isCovered).length;

    const status: TodayPeriodStatus = isNonSchoolDay
      ? "muted"
      : absences.length === 0
      ? "green"
      : uncoveredCount > 0
      ? "red"
      : "amber";

    const periodLabel = getOrdinalPeriodLabel(period);
    const periodTimeData = semester?.periodTimes?.[period - 1];
    const periodTime = periodTimeData
      ? `${periodTimeData.start}-${periodTimeData.end}`
      : null;

    return {
      period,
      periodLabel,
      periodTime,
      status,
      absenceCount: absences.length,
      uncoveredCount,
      absences,
    };
  });

  return { isNonSchoolDay, periods };
}
