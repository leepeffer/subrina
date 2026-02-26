import { getDayOfWeek } from "@/lib/dates";
import {
  getProfilePeriodNumbers,
  periodsToCoverageWindows,
  getScheduleProfile,
  resolveTeacherScheduleProfileId,
} from "@/lib/bell-schedules";
import type {
  CoverageWindow,
  Period,
  ScheduleCoverage,
  ScheduleEntry,
  SemesterConfig,
  Teacher,
} from "@/types";

const NO_SUB_REQUIRED_KEYWORDS = ["chapel", "connections"];

function uniqueSortedPeriods(periods: Period[]): Period[] {
  return [...new Set(periods)].sort((a, b) => a - b) as Period[];
}

export function getCoverageRequirement(
  entry: Pick<ScheduleEntry, "coverageRequirement">
): ScheduleCoverage {
  return entry.coverageRequirement ?? "requires_sub";
}

export function isNoSubRequiredEntry(
  entry: Pick<ScheduleEntry, "coverageRequirement">
): boolean {
  return getCoverageRequirement(entry) === "no_sub_required";
}

export function inferCoverageRequirementFromClassName(
  className: string
): ScheduleCoverage {
  const normalized = className.trim().toLowerCase();
  if (!normalized) return "requires_sub";

  return NO_SUB_REQUIRED_KEYWORDS.some((keyword) => normalized.includes(keyword))
    ? "no_sub_required"
    : "requires_sub";
}

export function filterCoverageRequiredPeriodsForTeacherDate(params: {
  teacher: Pick<Teacher, "schedule"> &
    Partial<Pick<Teacher, "teacherType" | "scheduleProfileId">>;
  semester?: SemesterConfig;
  date: string;
  periods: Period[];
}): Period[] {
  const validPeriods = new Set<Period>();
  if (params.semester && params.teacher.teacherType) {
    const profileId = resolveTeacherScheduleProfileId(
      params.teacher as Pick<Teacher, "teacherType" | "scheduleProfileId">,
      params.semester
    );
    const profile = getScheduleProfile(params.semester, profileId);
    if (profile) {
      getProfilePeriodNumbers(profile).forEach((period) => validPeriods.add(period));
    }
  }

  const requestedPeriods =
    validPeriods.size > 0
      ? params.periods.filter((period) => validPeriods.has(period))
      : params.periods;

  const dayOfWeek = getDayOfWeek(params.date);
  if (!dayOfWeek) return uniqueSortedPeriods(requestedPeriods);

  const dayScheduleEntries = params.teacher.schedule.filter(
    (entry) => entry.day === dayOfWeek
  );
  if (dayScheduleEntries.length === 0) {
    return uniqueSortedPeriods(requestedPeriods);
  }

  const subRequiredPeriods = new Set(
    dayScheduleEntries
      .filter((entry) => !isNoSubRequiredEntry(entry))
      .map((entry) => entry.period)
  );

  return uniqueSortedPeriods(
    requestedPeriods.filter((period) => subRequiredPeriods.has(period))
  );
}

export function getSubRequiredScheduleEntriesForDate(params: {
  teacher: Pick<Teacher, "schedule">;
  date: string;
}): ScheduleEntry[] {
  const dayOfWeek = getDayOfWeek(params.date);
  if (!dayOfWeek) return [];

  return params.teacher.schedule.filter(
    (entry) => entry.day === dayOfWeek && !isNoSubRequiredEntry(entry)
  );
}

export function buildCoverageWindowsForTeacherDate(params: {
  teacher: Pick<Teacher, "teacherType" | "scheduleProfileId">;
  semester: SemesterConfig;
  periods: Period[];
}): CoverageWindow[] {
  const profileId = resolveTeacherScheduleProfileId(params.teacher, params.semester);
  return periodsToCoverageWindows({
    semester: params.semester,
    profileId,
    periods: params.periods,
  });
}

export function inferSubjectFromClassName(className: string): string | undefined {
  const normalized = className.trim();
  if (!normalized) return undefined;

  const subjectMatch = normalized.match(/^(.+?)\s+\d/);
  const inferred = (subjectMatch?.[1] ?? normalized).trim();
  return inferred || undefined;
}

export function inferSubjectCandidatesFromScheduleEntries(
  entries: Array<Pick<ScheduleEntry, "className">>
): string[] {
  const seen = new Set<string>();
  const subjects: string[] = [];

  for (const entry of entries) {
    const inferred = inferSubjectFromClassName(entry.className);
    if (!inferred) continue;
    const key = inferred.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    subjects.push(inferred);
  }

  return subjects;
}

export function inferSingleSubjectFromScheduleEntries(
  entries: Array<Pick<ScheduleEntry, "className">>
): string | undefined {
  const subjects = inferSubjectCandidatesFromScheduleEntries(entries);
  return subjects.length === 1 ? subjects[0] : undefined;
}
