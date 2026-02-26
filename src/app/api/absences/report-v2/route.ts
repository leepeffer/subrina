import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { verifyApiRequest } from "@/lib/api-auth";
import { absenceReportV2Schema } from "@/lib/validation";
import {
  addAbsence,
  deleteAbsence,
  findAbsencesByTeacherAndDate,
  getSemester,
  getTeacher,
  updateAbsence,
} from "@/lib/data";
import {
  buildCoverageWindowsForTeacherDate,
  filterCoverageRequiredPeriodsForTeacherDate,
  getSubRequiredScheduleEntriesForDate,
} from "@/lib/schedule";
import { expandSchoolDatesInRange } from "@/lib/absence-form-utils";
import type { Absence, Assignment, Period, ScheduleEntry } from "@/types";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

interface ReportOverride {
  period: Period;
  enabled?: boolean;
  subjectNeeded?: string;
  className?: string;
}

interface ResolvedPeriodRow {
  period: Period;
  className: string;
  subjectNeeded: string;
}

function uniqueSortedPeriods(periods: Period[]): Period[] {
  return [...new Set(periods)].sort((a, b) => a - b) as Period[];
}

export function removePeriodFromAssignments(
  assignments: Assignment[],
  period: Period
): Assignment[] {
  return assignments
    .map((assignment) => ({
      ...assignment,
      periods: assignment.periods.filter((value) => value !== period),
    }))
    .filter((assignment) => assignment.periods.length > 0);
}

export function pickFirstEntryPerPeriod(entries: ScheduleEntry[]): {
  byPeriod: Map<Period, ScheduleEntry>;
  duplicatePeriods: Period[];
} {
  const byPeriod = new Map<Period, ScheduleEntry>();
  const duplicates = new Set<Period>();

  for (const entry of entries) {
    if (byPeriod.has(entry.period)) {
      duplicates.add(entry.period);
      continue;
    }
    byPeriod.set(entry.period, entry);
  }

  return {
    byPeriod,
    duplicatePeriods: [...duplicates].sort((a, b) => a - b) as Period[],
  };
}

export function resolveRowForPeriod(params: {
  period: Period;
  entry: ScheduleEntry | undefined;
  override: ReportOverride | undefined;
}): ResolvedPeriodRow | null {
  const className = params.override?.enabled
    ? params.override.className?.trim() ?? params.entry?.className?.trim() ?? ""
    : params.entry?.className?.trim() ?? "";

  const subjectNeeded = params.override?.enabled
    ? params.override.subjectNeeded?.trim() ?? params.entry?.subject?.trim() ?? ""
    : params.entry?.subject?.trim() ?? "";

  if (!className || !subjectNeeded) return null;

  return {
    period: params.period,
    className,
    subjectNeeded,
  };
}

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = (await request.json().catch(() => ({}))) as unknown;
  const parsed = absenceReportV2Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const teacher = await getTeacher(parsed.data.teacherId);
  if (!teacher) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }

  const semester = await getSemester();
  const selectedDates = expandSchoolDatesInRange(
    parsed.data.startDate,
    parsed.data.endDate,
    semester
  );
  if (selectedDates.length === 0) {
    return NextResponse.json(
      { error: "Selected date range does not include any school days." },
      { status: 400 }
    );
  }

  const overridesByPeriod = new Map<Period, ReportOverride>();
  parsed.data.overrides.forEach((override) => {
    overridesByPeriod.set(override.period as Period, override as ReportOverride);
  });

  let createdCount = 0;
  let replacedCount = 0;
  const warnings: string[] = [];
  const skipped: Array<{ date: string; period: Period; reason: string }> = [];
  const now = new Date().toISOString();

  for (const date of selectedDates) {
    const subRequiredEntries = getSubRequiredScheduleEntriesForDate({
      teacher,
      date,
    });
    const { byPeriod, duplicatePeriods } = pickFirstEntryPerPeriod(subRequiredEntries);
    if (duplicatePeriods.length > 0) {
      warnings.push(
        `${date}: duplicate schedule entries for period(s) ${duplicatePeriods.join(
          ", "
        )}; first row used.`
      );
    }

    const periodsForDate = parsed.data.isAllDay
      ? uniqueSortedPeriods([...byPeriod.keys()])
      : filterCoverageRequiredPeriodsForTeacherDate({
          teacher,
          semester,
          date,
          periods: parsed.data.selectedPeriods as Period[],
        });

    if (periodsForDate.length === 0) continue;

    for (const period of periodsForDate) {
      const resolved = resolveRowForPeriod({
        period,
        entry: byPeriod.get(period),
        override: overridesByPeriod.get(period),
      });
      if (!resolved) {
        skipped.push({
          date,
          period,
          reason: "Missing class name or subject.",
        });
        continue;
      }

      const existingForDate = await findAbsencesByTeacherAndDate(teacher.id, date);
      const overlaps = existingForDate.filter((absence) =>
        absence.periods.includes(period)
      );

      for (const overlap of overlaps) {
        const remainingPeriods = overlap.periods.filter((value) => value !== period);
        if (remainingPeriods.length === 0) {
          await deleteAbsence(overlap.id);
          replacedCount += 1;
          continue;
        }

        const nextAssignments = removePeriodFromAssignments(overlap.assignments, period);
        const nextCoverageWindows = buildCoverageWindowsForTeacherDate({
          teacher,
          semester,
          periods: remainingPeriods,
        });

        const updated = await updateAbsence(overlap.id, {
          periods: remainingPeriods,
          coverageWindows: nextCoverageWindows,
          assignments: nextAssignments,
          updatedAt: now,
        });
        if (updated) {
          replacedCount += 1;
        }
      }

      const coverageWindows = buildCoverageWindowsForTeacherDate({
        teacher,
        semester,
        periods: [period],
      });

      const absence: Absence = {
        id: uuid(),
        teacherId: teacher.id,
        teacherName: teacher.name,
        date,
        periods: [period],
        coverageWindows,
        subjectNeeded: resolved.subjectNeeded,
        className: resolved.className,
        assignments: [],
        notes: parsed.data.notes?.trim() ?? "",
        reportedAt: now,
        updatedAt: now,
      };

      await addAbsence(absence);
      createdCount += 1;
    }
  }

  return NextResponse.json({
    created: createdCount,
    replaced: replacedCount,
    skipped,
    warnings,
    totalDates: selectedDates.length,
  });
}
