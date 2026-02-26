import { getAbsences, getSemester, getTeachers } from "@/lib/data";
import { getDayOfWeek, isSameSchoolWeek } from "@/lib/dates";
import { isTeacherAssistantType } from "@/lib/teacher-types";
import {
  areCoverageWindowsFullyCovered,
  buildTeacherBusyWindowsForDay,
  getDefaultScheduleProfileMapping,
  getDefaultScheduleProfiles,
  getProfilePeriodNumbers,
  getScheduleProfile,
  periodsToCoverageWindows,
  resolveTeacherScheduleProfileId,
  subtractCoverageWindows,
  windowsOverlap,
} from "@/lib/bell-schedules";
import type {
  Absence,
  AvailabilityCandidate,
  AvailabilityRequest,
  CoverageWindow,
  MatchRequest,
  Period,
  PeriodRankedSubs,
  RankedSub,
  ScheduleProfileId,
  SemesterConfig,
  Teacher,
} from "@/types";

interface MatchingDeps {
  getTeachers: typeof getTeachers;
  getAbsences: typeof getAbsences;
  getSemester: typeof getSemester;
}
type MatchingDepOverrides = Partial<MatchingDeps>;

const defaultMatchingDeps: MatchingDeps = {
  getTeachers,
  getAbsences,
  getSemester,
};

const fallbackMatchingSemester: SemesterConfig = (() => {
  const scheduleProfiles = getDefaultScheduleProfiles();
  const secondaryProfile =
    scheduleProfiles.find((profile) => profile.id === "secondary") ??
    scheduleProfiles[0];

  return {
    name: "Fallback Semester",
    startDate: "2000-01-01",
    endDate: "2100-12-31",
    scheduleProfiles,
    defaultScheduleProfileByTeacherType: getDefaultScheduleProfileMapping(),
    periodsPerDay: secondaryProfile.periodTimes.length,
    periodLabels: [...secondaryProfile.periodLabels],
    periodTimes: secondaryProfile.periodTimes.map((period) => ({ ...period })),
    daysOfWeek: [...(secondaryProfile.daysOfWeek ?? [])],
    holidays: [],
    defaultMaxSubsPerWeek: 6,
    notificationDefaults: {
      email: false,
      whatsapp: false,
    },
  };
})();

function resolveMatchingDeps(overrides?: MatchingDepOverrides): MatchingDeps {
  if (!overrides) {
    return defaultMatchingDeps;
  }

  return {
    getTeachers: overrides.getTeachers ?? defaultMatchingDeps.getTeachers,
    getAbsences: overrides.getAbsences ?? defaultMatchingDeps.getAbsences,
    getSemester:
      overrides.getSemester ??
      (overrides.getTeachers || overrides.getAbsences
        ? async () => fallbackMatchingSemester
        : defaultMatchingDeps.getSemester),
  };
}

function appendCoverageWindows(
  map: Map<string, CoverageWindow[]>,
  teacherId: string,
  windows: CoverageWindow[]
): void {
  if (windows.length === 0) return;
  const existing = map.get(teacherId) ?? [];
  map.set(teacherId, [...existing, ...windows]);
}

function getAbsenceCoverageWindows(params: {
  absence: Absence;
  semester: SemesterConfig;
  teacherById: Map<string, Teacher>;
}): CoverageWindow[] {
  const explicit = params.absence.coverageWindows;
  if (Array.isArray(explicit) && explicit.length > 0) {
    return explicit;
  }

  const absentTeacher = params.teacherById.get(params.absence.teacherId);
  if (!absentTeacher) return [];

  const profileId = resolveTeacherScheduleProfileId(absentTeacher, params.semester);
  return periodsToCoverageWindows({
    semester: params.semester,
    profileId,
    periods: params.absence.periods,
  });
}

function getAssignmentCoverageWindows(params: {
  absence: Absence;
  assignmentPeriods: Period[];
  semester: SemesterConfig;
  teacherById: Map<string, Teacher>;
}): CoverageWindow[] {
  const assignmentPeriodSet = new Set(params.assignmentPeriods);
  return getAbsenceCoverageWindows({
    absence: params.absence,
    semester: params.semester,
    teacherById: params.teacherById,
  }).filter((window) => assignmentPeriodSet.has(window.period));
}

function uniqueSortedPeriods(values: Period[]): Period[] {
  return [...new Set(values)].sort((a, b) => a - b) as Period[];
}

function getOverlappingPeriodsForProfile(params: {
  semester: SemesterConfig;
  profileId: ScheduleProfileId;
  windows: CoverageWindow[];
}): Period[] {
  const profile = getScheduleProfile(params.semester, params.profileId);
  if (!profile) return [];

  const profileWindows = periodsToCoverageWindows({
    semester: params.semester,
    profileId: params.profileId,
    periods: getProfilePeriodNumbers(profile),
  });

  const periods = profileWindows
    .filter((profileWindow) =>
      params.windows.some((window) => windowsOverlap(profileWindow, window))
    )
    .map((window) => window.period);

  return uniqueSortedPeriods(periods);
}

function hasAdjacentPeriods(left: Period[], right: Period[]): boolean {
  return left.some((period) => right.some((candidate) => Math.abs(candidate - period) === 1));
}

function resolveRequiredWindows(params: {
  requestPeriods: Period[];
  requestProfileId?: ScheduleProfileId;
  excludeTeacherId?: string;
  semester: SemesterConfig;
  teacherById: Map<string, Teacher>;
  requireExplicitProfileWithoutTeacher: boolean;
}): { profileId: ScheduleProfileId; windows: CoverageWindow[] } {
  let profileId: ScheduleProfileId | undefined = params.requestProfileId;

  if (!profileId && params.excludeTeacherId) {
    const absentTeacher = params.teacherById.get(params.excludeTeacherId);
    if (absentTeacher) {
      profileId = resolveTeacherScheduleProfileId(absentTeacher, params.semester);
    }
  }

  if (!profileId && params.requireExplicitProfileWithoutTeacher) {
    throw new Error(
      "Availability periods are ambiguous across schedules. Provide profileId (secondary, elementary, or pre_k)."
    );
  }

  if (profileId && !getScheduleProfile(params.semester, profileId)) {
    throw new Error(`Unknown schedule profile "${profileId}".`);
  }

  const resolvedProfileId = profileId ?? "secondary";
  if (!getScheduleProfile(params.semester, resolvedProfileId)) {
    throw new Error(`Unknown schedule profile "${resolvedProfileId}".`);
  }
  const windows = periodsToCoverageWindows({
    semester: params.semester,
    profileId: resolvedProfileId,
    periods: params.requestPeriods,
  });
  return { profileId: resolvedProfileId, windows };
}

interface CandidateContext {
  dayOfWeek: NonNullable<ReturnType<typeof getDayOfWeek>>;
  requiredWindows: CoverageWindow[];
  dateAssignedWindowsByTeacher: Map<string, CoverageWindow[]>;
  semester: SemesterConfig;
}

function candidateFullyCoversRequiredWindows(
  teacher: Teacher,
  context: CandidateContext
): {
  requestedCandidatePeriods: Period[];
  existingCandidatePeriods: Period[];
} | null {
  const teacherProfileId = resolveTeacherScheduleProfileId(teacher, context.semester);
  const profile = getScheduleProfile(context.semester, teacherProfileId);
  if (!profile) return null;

  const baseWindows = periodsToCoverageWindows({
    semester: context.semester,
    profileId: teacherProfileId,
    periods: getProfilePeriodNumbers(profile),
  });

  const busyWindows = buildTeacherBusyWindowsForDay({
    teacher,
    semester: context.semester,
    day: context.dayOfWeek,
  });
  const assignedWindows = context.dateAssignedWindowsByTeacher.get(teacher.id) ?? [];
  const blockedWindows = [...busyWindows, ...assignedWindows];

  const availableWindows = subtractCoverageWindows(
    baseWindows,
    blockedWindows,
    teacherProfileId
  );
  const fullCoverage = areCoverageWindowsFullyCovered(
    context.requiredWindows,
    availableWindows
  );
  if (!fullCoverage) return null;

  const requestedCandidatePeriods = getOverlappingPeriodsForProfile({
    semester: context.semester,
    profileId: teacherProfileId,
    windows: context.requiredWindows,
  });
  const existingCandidatePeriods = getOverlappingPeriodsForProfile({
    semester: context.semester,
    profileId: teacherProfileId,
    windows: assignedWindows,
  });

  return {
    requestedCandidatePeriods,
    existingCandidatePeriods,
  };
}

function buildSharedMatchState(params: {
  date: string;
  teachers: Teacher[];
  absences: Absence[];
  semester: SemesterConfig;
}): {
  dayOfWeek: NonNullable<ReturnType<typeof getDayOfWeek>>;
  weekSubCounts: Map<string, number>;
  semesterSubCounts: Map<string, number>;
  dateAssignedWindowsByTeacher: Map<string, CoverageWindow[]>;
  absentTeacherIds: Set<string>;
} {
  const dayOfWeek = getDayOfWeek(params.date);
  if (!dayOfWeek) {
    throw new Error("Invalid school date.");
  }

  const teacherById = new Map(params.teachers.map((teacher) => [teacher.id, teacher]));
  const weekAbsences = params.absences.filter((absence) =>
    isSameSchoolWeek(absence.date, params.date)
  );
  const dateAbsences = params.absences.filter((absence) => absence.date === params.date);

  const weekSubCounts = new Map<string, number>();
  const semesterSubCounts = new Map<string, number>();
  const dateAssignedWindowsByTeacher = new Map<string, CoverageWindow[]>();

  weekAbsences.forEach((absence) => {
    absence.assignments.forEach((assignment) => {
      if (assignment.status === "cancelled") return;
      const current = weekSubCounts.get(assignment.subTeacherId) ?? 0;
      weekSubCounts.set(assignment.subTeacherId, current + assignment.periods.length);
    });
  });

  params.absences.forEach((absence) => {
    absence.assignments.forEach((assignment) => {
      if (assignment.status === "cancelled") return;
      const current = semesterSubCounts.get(assignment.subTeacherId) ?? 0;
      semesterSubCounts.set(
        assignment.subTeacherId,
        current + assignment.periods.length
      );
    });
  });

  dateAbsences.forEach((absence) => {
    absence.assignments.forEach((assignment) => {
      if (assignment.status === "cancelled") return;
      appendCoverageWindows(
        dateAssignedWindowsByTeacher,
        assignment.subTeacherId,
        getAssignmentCoverageWindows({
          absence,
          assignmentPeriods: assignment.periods,
          semester: params.semester,
          teacherById,
        })
      );
    });
  });

  return {
    dayOfWeek,
    weekSubCounts,
    semesterSubCounts,
    dateAssignedWindowsByTeacher,
    absentTeacherIds: new Set(dateAbsences.map((absence) => absence.teacherId)),
  };
}

export async function findAvailableSubs(
  request: MatchRequest,
  deps?: MatchingDepOverrides
): Promise<RankedSub[]> {
  const resolvedDeps = resolveMatchingDeps(deps);
  const [teachers, allAbsences, semester] = await Promise.all([
    resolvedDeps.getTeachers(),
    resolvedDeps.getAbsences(),
    resolvedDeps.getSemester(),
  ]);

  const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]));
  const resolved = resolveRequiredWindows({
    requestPeriods: request.periods,
    requestProfileId: request.profileId,
    excludeTeacherId: request.excludeTeacherId,
    semester,
    teacherById,
    requireExplicitProfileWithoutTeacher: false,
  });
  if (resolved.windows.length === 0) return [];

  const shared = buildSharedMatchState({
    date: request.date,
    teachers,
    absences: allAbsences,
    semester,
  });

  const results: RankedSub[] = [];

  for (const teacher of teachers) {
    const flags: string[] = [];

    if (teacher.id === request.excludeTeacherId) continue;
    if (shared.absentTeacherIds.has(teacher.id)) continue;

    const coverage = candidateFullyCoversRequiredWindows(teacher, {
      dayOfWeek: shared.dayOfWeek,
      requiredWindows: resolved.windows,
      dateAssignedWindowsByTeacher: shared.dateAssignedWindowsByTeacher,
      semester,
    });
    if (!coverage) continue;

    if (teacher.subjects.includes(request.subjectNeeded)) continue;
    if (isTeacherAssistantType(teacher)) flags.push("TA");

    const weekCount = shared.weekSubCounts.get(teacher.id) ?? 0;
    if (weekCount >= teacher.maxSubsPerWeek) continue;

    let score = 100;
    const semesterCount = shared.semesterSubCounts.get(teacher.id) ?? 0;

    for (const period of coverage.requestedCandidatePeriods) {
      const prefYes = teacher.availabilityPreferences.preferYes.some(
        (pref) => pref.day === shared.dayOfWeek && pref.period === period
      );
      const prefNot = teacher.availabilityPreferences.preferNot.some(
        (pref) => pref.day === shared.dayOfWeek && pref.period === period
      );
      if (prefYes) score += 15;
      if (prefNot) {
        score -= 30;
        flags.push(`prefer-not-period-${period}`);
      }
    }

    score -= weekCount * 10;
    score -= semesterCount;

    if (isTeacherAssistantType(teacher)) {
      score -= 5;
    }

    if (hasAdjacentPeriods(coverage.existingCandidatePeriods, coverage.requestedCandidatePeriods)) {
      score += 20;
      flags.push("continuity-bonus");
    }

    results.push({
      teacher,
      score,
      weekSubCount: weekCount,
      semesterSubCount: semesterCount,
      flags,
    });
  }

  results.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.teacher.name.localeCompare(right.teacher.name);
  });

  return results;
}

export async function findAvailableSubsByPeriod(
  request: MatchRequest,
  deps?: MatchingDepOverrides
): Promise<PeriodRankedSubs[]> {
  const periods = uniqueSortedPeriods(request.periods);
  const results: PeriodRankedSubs[] = [];

  for (const period of periods) {
    const candidates = await findAvailableSubs(
      {
        ...request,
        periods: [period],
      },
      deps
    );

    results.push({ period, candidates });
  }

  return results;
}

export async function findAvailableTeachers(
  request: AvailabilityRequest,
  deps?: MatchingDepOverrides
): Promise<AvailabilityCandidate[]> {
  const resolvedDeps = resolveMatchingDeps(deps);
  const [teachers, allAbsences, semester] = await Promise.all([
    resolvedDeps.getTeachers(),
    resolvedDeps.getAbsences(),
    resolvedDeps.getSemester(),
  ]);

  const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]));
  const resolved = resolveRequiredWindows({
    requestPeriods: request.periods,
    requestProfileId: request.profileId,
    excludeTeacherId: request.excludeTeacherId,
    semester,
    teacherById,
    requireExplicitProfileWithoutTeacher: true,
  });
  if (resolved.windows.length === 0) return [];

  const shared = buildSharedMatchState({
    date: request.date,
    teachers,
    absences: allAbsences,
    semester,
  });

  const results: AvailabilityCandidate[] = [];

  for (const teacher of teachers) {
    const flags: string[] = [];

    if (request.excludeTeacherId && teacher.id === request.excludeTeacherId) continue;
    if (shared.absentTeacherIds.has(teacher.id)) continue;

    const coverage = candidateFullyCoversRequiredWindows(teacher, {
      dayOfWeek: shared.dayOfWeek,
      requiredWindows: resolved.windows,
      dateAssignedWindowsByTeacher: shared.dateAssignedWindowsByTeacher,
      semester,
    });
    if (!coverage) continue;

    const weekCount = shared.weekSubCounts.get(teacher.id) ?? 0;
    if (weekCount >= teacher.maxSubsPerWeek) continue;

    let score = 100;
    const semesterCount = shared.semesterSubCounts.get(teacher.id) ?? 0;

    for (const period of coverage.requestedCandidatePeriods) {
      const prefYes = teacher.availabilityPreferences.preferYes.some(
        (pref) => pref.day === shared.dayOfWeek && pref.period === period
      );
      const prefNot = teacher.availabilityPreferences.preferNot.some(
        (pref) => pref.day === shared.dayOfWeek && pref.period === period
      );
      if (prefYes) score += 15;
      if (prefNot) {
        score -= 30;
        flags.push(`prefer-not-period-${period}`);
      }
    }

    score -= weekCount * 10;
    score -= semesterCount;

    if (isTeacherAssistantType(teacher)) {
      score -= 5;
      flags.push("TA");
    }

    const subjectNeeded = request.subjectNeeded?.trim();
    const isRestrictedForSubject = subjectNeeded
      ? teacher.subjects.includes(subjectNeeded)
      : false;
    if (isRestrictedForSubject) {
      continue;
    }

    const subjectMatch = Boolean(subjectNeeded);
    if (subjectMatch) {
      score += 25;
      flags.push("subject-match");
    }

    if (hasAdjacentPeriods(coverage.existingCandidatePeriods, coverage.requestedCandidatePeriods)) {
      score += 20;
      flags.push("continuity-bonus");
    }

    results.push({
      teacher,
      score,
      weekSubCount: weekCount,
      semesterSubCount: semesterCount,
      flags,
      subjectMatch,
    });
  }

  results.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.teacher.name.localeCompare(right.teacher.name);
  });

  return results;
}
