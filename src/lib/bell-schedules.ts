import type {
  CoverageWindow,
  DayOfWeek,
  Period,
  ScheduleEntry,
  ScheduleProfile,
  ScheduleProfileId,
  SemesterConfig,
  Teacher,
  TeacherType,
} from "@/types";

const DEFAULT_DAYS_OF_WEEK: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

const SECONDARY_PROFILE: ScheduleProfile = {
  id: "secondary",
  name: "Secondary",
  periodLabels: [
    "Period 1",
    "Period 2",
    "Recess",
    "Period 3",
    "Period 4",
    "Period 5",
    "Lunch",
    "Period 6",
    "Period 7",
    "Period 8",
  ],
  periodTimes: [
    { start: "08:13", end: "08:58" },
    { start: "09:02", end: "09:47" },
    { start: "09:47", end: "09:57" },
    { start: "09:57", end: "10:42" },
    { start: "10:46", end: "11:31" },
    { start: "11:34", end: "12:15" },
    { start: "12:15", end: "13:02" },
    { start: "13:02", end: "13:47" },
    { start: "13:51", end: "14:36" },
    { start: "14:40", end: "15:25" },
  ],
  daysOfWeek: DEFAULT_DAYS_OF_WEEK,
  enabled: true,
};

const ELEMENTARY_PROFILE: ScheduleProfile = {
  id: "elementary",
  name: "Elementary",
  periodLabels: [
    "Period 1",
    "Period 2",
    "Recess 1",
    "Period 3",
    "Period 4",
    "Lunch",
    "Period 5",
    "Period 6",
    "Recess 2",
    "Period 7",
    "Period 8",
  ],
  periodTimes: [
    { start: "08:00", end: "08:45" },
    { start: "08:45", end: "09:30" },
    { start: "09:30", end: "09:45" },
    { start: "09:45", end: "10:30" },
    { start: "10:30", end: "11:15" },
    { start: "11:15", end: "12:00" },
    { start: "12:05", end: "12:50" },
    { start: "12:50", end: "13:35" },
    { start: "13:35", end: "13:50" },
    { start: "13:50", end: "14:35" },
    { start: "14:35", end: "15:20" },
  ],
  daysOfWeek: DEFAULT_DAYS_OF_WEEK,
  enabled: true,
};

const PRE_K_PROFILE: ScheduleProfile = {
  id: "pre_k",
  name: "Pre-K",
  periodLabels: Array.from({ length: 16 }, (_, i) => `Period ${i + 1}`),
  periodTimes: [
    { start: "07:50", end: "08:05" },
    { start: "08:05", end: "08:40" },
    { start: "08:45", end: "09:15" },
    { start: "09:20", end: "09:40" },
    { start: "09:40", end: "10:10" },
    { start: "10:10", end: "10:50" },
    { start: "10:50", end: "11:10" },
    { start: "11:10", end: "11:15" },
    { start: "11:15", end: "11:45" },
    { start: "11:45", end: "12:00" },
    { start: "12:00", end: "13:00" },
    { start: "13:00", end: "13:30" },
    { start: "13:30", end: "13:50" },
    { start: "13:50", end: "14:20" },
    { start: "14:20", end: "15:00" },
    { start: "15:00", end: "15:25" },
  ],
  daysOfWeek: DEFAULT_DAYS_OF_WEEK,
  enabled: true,
};

const PROFILE_ORDER: ScheduleProfileId[] = ["secondary", "elementary", "pre_k"];

const DEFAULT_PROFILE_BY_TEACHER_TYPE: Record<TeacherType, ScheduleProfileId> = {
  secondary_teacher: "secondary",
  elementary_teacher: "elementary",
  preschool_prek_teacher: "pre_k",
  teacher_assistant: "secondary",
  ell_teacher: "secondary",
  specials_teacher: "secondary",
};

const NON_PERIOD_LABEL_KEYWORDS = [
  "recess",
  "lunch",
  "break",
  "snack",
  "nap",
  "dismissal",
  "bathroom",
  "arrival",
  "pack up",
  "morning routine",
  "morning meeting",
];

interface MinuteWindow {
  start: number;
  end: number;
}

export function getDefaultScheduleProfiles(): ScheduleProfile[] {
  return [SECONDARY_PROFILE, ELEMENTARY_PROFILE, PRE_K_PROFILE].map((profile) => ({
    ...profile,
    periodLabels: [...profile.periodLabels],
    periodTimes: profile.periodTimes.map((period) => ({ ...period })),
    daysOfWeek: [...(profile.daysOfWeek ?? DEFAULT_DAYS_OF_WEEK)],
  }));
}

export function getDefaultScheduleProfileMapping(): Record<
  TeacherType,
  ScheduleProfileId
> {
  return { ...DEFAULT_PROFILE_BY_TEACHER_TYPE };
}

function normalizeProfile(profile: ScheduleProfile): ScheduleProfile {
  const periodTimes = profile.periodTimes.map((period) => ({
    start: period.start.trim(),
    end: period.end.trim(),
  }));

  const periodLabels =
    profile.periodLabels.length === periodTimes.length
      ? profile.periodLabels.map((label) => label.trim())
      : periodTimes.map((_, index) => `Period ${index + 1}`);

  return {
    ...profile,
    periodLabels,
    periodTimes,
    daysOfWeek:
      profile.daysOfWeek && profile.daysOfWeek.length > 0
        ? [...profile.daysOfWeek]
        : [...DEFAULT_DAYS_OF_WEEK],
    enabled: profile.enabled ?? true,
  };
}

function normalizeLabelLookup(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function isNonPeriodLabel(label: string | undefined | null): boolean {
  if (!label) return false;
  const normalized = normalizeLabelLookup(label);
  if (!normalized) return false;
  return NON_PERIOD_LABEL_KEYWORDS.some((keyword) =>
    normalized.includes(keyword)
  );
}

function mergeProfiles(
  defaults: ScheduleProfile[],
  incoming: ScheduleProfile[]
): ScheduleProfile[] {
  const byId = new Map<ScheduleProfileId, ScheduleProfile>();

  defaults.forEach((profile) => byId.set(profile.id, normalizeProfile(profile)));
  incoming
    .filter((profile) => profile?.id)
    .forEach((profile) => byId.set(profile.id, normalizeProfile(profile)));

  const base = PROFILE_ORDER.filter((id) => byId.has(id)).map((id) => byId.get(id)!);
  const extras = Array.from(byId.values()).filter(
    (profile) => !PROFILE_ORDER.includes(profile.id)
  );
  return [...base, ...extras];
}

export function normalizeSemesterConfig(semester: SemesterConfig): SemesterConfig {
  const defaults = getDefaultScheduleProfiles();
  const incomingProfiles = Array.isArray(semester.scheduleProfiles)
    ? semester.scheduleProfiles
    : [];
  const scheduleProfiles = mergeProfiles(defaults, incomingProfiles);

  const knownProfileIds = new Set(scheduleProfiles.map((profile) => profile.id));
  const mergedMapping = {
    ...DEFAULT_PROFILE_BY_TEACHER_TYPE,
    ...(semester.defaultScheduleProfileByTeacherType ?? {}),
  };

  const defaultScheduleProfileByTeacherType = Object.fromEntries(
    Object.entries(mergedMapping).map(([teacherType, profileId]) => {
      const resolved = knownProfileIds.has(profileId as ScheduleProfileId)
        ? (profileId as ScheduleProfileId)
        : DEFAULT_PROFILE_BY_TEACHER_TYPE[teacherType as TeacherType];
      return [teacherType, resolved];
    })
  ) as Record<TeacherType, ScheduleProfileId>;

  const secondaryProfile =
    scheduleProfiles.find((profile) => profile.id === "secondary") ?? defaults[0];

  return {
    ...semester,
    scheduleProfiles,
    defaultScheduleProfileByTeacherType,
    // Legacy compatibility mirrors secondary profile.
    periodsPerDay: secondaryProfile.periodTimes.length,
    periodLabels: [...secondaryProfile.periodLabels],
    periodTimes: secondaryProfile.periodTimes.map((period) => ({ ...period })),
    daysOfWeek:
      semester.daysOfWeek && semester.daysOfWeek.length > 0
        ? semester.daysOfWeek
        : [...DEFAULT_DAYS_OF_WEEK],
  };
}

export function getScheduleProfile(
  semester: SemesterConfig,
  profileId: ScheduleProfileId
): ScheduleProfile | undefined {
  return normalizeSemesterConfig(semester).scheduleProfiles?.find(
    (profile) => profile.id === profileId
  );
}

export function getTeacherScheduleProfile(
  teacher: Pick<Teacher, "teacherType" | "scheduleProfileId">,
  semester: SemesterConfig
): ScheduleProfile {
  const profileId = resolveTeacherScheduleProfileId(teacher, semester);
  const profile = getScheduleProfile(semester, profileId);
  if (profile) return profile;
  return getDefaultScheduleProfiles()[0];
}

export function resolveTeacherScheduleProfileId(
  teacher: Pick<Teacher, "teacherType" | "scheduleProfileId">,
  semester: SemesterConfig
): ScheduleProfileId {
  const normalizedSemester = normalizeSemesterConfig(semester);
  const validProfileIds = new Set(
    normalizedSemester.scheduleProfiles?.map((profile) => profile.id)
  );

  if (teacher.scheduleProfileId && validProfileIds.has(teacher.scheduleProfileId)) {
    return teacher.scheduleProfileId;
  }

  return (
    normalizedSemester.defaultScheduleProfileByTeacherType?.[teacher.teacherType] ??
    DEFAULT_PROFILE_BY_TEACHER_TYPE[teacher.teacherType] ??
    "secondary"
  );
}

export function listScheduleProfileIds(semester: SemesterConfig): ScheduleProfileId[] {
  return (normalizeSemesterConfig(semester).scheduleProfiles ?? []).map(
    (profile) => profile.id
  );
}

export function getProfilePeriodNumbers(profile: ScheduleProfile): Period[] {
  return profile.periodTimes.map((_, index) => index + 1);
}

export function getProfilePeriodLabel(
  profile: ScheduleProfile,
  period: Period
): string {
  return profile.periodLabels[period - 1] ?? `Period ${period}`;
}

export function getPeriodWindow(
  semester: SemesterConfig,
  profileId: ScheduleProfileId,
  period: Period
): CoverageWindow | null {
  const profile = getScheduleProfile(semester, profileId);
  if (!profile) return null;
  const periodTime = profile.periodTimes[period - 1];
  if (!periodTime) return null;

  return {
    period,
    profileId,
    start: periodTime.start,
    end: periodTime.end,
  };
}

export function periodsToCoverageWindows(params: {
  semester: SemesterConfig;
  profileId: ScheduleProfileId;
  periods: Period[];
}): CoverageWindow[] {
  const windows = params.periods
    .map((period) => getPeriodWindow(params.semester, params.profileId, period))
    .filter((window): window is CoverageWindow => window !== null);

  return dedupeSortedCoverageWindows(windows);
}

export function buildCoverageWindowsForScheduleEntries(params: {
  semester: SemesterConfig;
  profileId: ScheduleProfileId;
  entries: Array<Pick<ScheduleEntry, "period">>;
}): CoverageWindow[] {
  return periodsToCoverageWindows({
    semester: params.semester,
    profileId: params.profileId,
    periods: params.entries.map((entry) => entry.period),
  });
}

export function buildTeacherBusyWindowsForDay(params: {
  teacher: Pick<Teacher, "teacherType" | "scheduleProfileId" | "schedule">;
  semester: SemesterConfig;
  day: DayOfWeek;
}): CoverageWindow[] {
  const profileId = resolveTeacherScheduleProfileId(params.teacher, params.semester);
  const dayEntries = params.teacher.schedule.filter((entry) => entry.day === params.day);
  return buildCoverageWindowsForScheduleEntries({
    semester: params.semester,
    profileId,
    entries: dayEntries,
  });
}

export function parseTimeToMinutes(value: string): number | null {
  const normalized = value.trim().toLowerCase().replace(/\./g, ":");
  const match = normalized.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  const ampm = match[3];

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (minutes < 0 || minutes > 59) return null;

  if (ampm) {
    if (hours < 1 || hours > 12) return null;
    if (ampm === "pm" && hours < 12) hours += 12;
    if (ampm === "am" && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return hours * 60 + minutes;
}

function toMinuteWindow(window: CoverageWindow): MinuteWindow | null {
  const start = parseTimeToMinutes(window.start);
  const end = parseTimeToMinutes(window.end);
  if (start === null || end === null) return null;
  if (end <= start) return null;
  return { start, end };
}

function dedupeSortedCoverageWindows(windows: CoverageWindow[]): CoverageWindow[] {
  const keySet = new Set<string>();
  const deduped: CoverageWindow[] = [];

  windows.forEach((window) => {
    const key = `${window.profileId}|${window.period}|${window.start}|${window.end}`;
    if (keySet.has(key)) return;
    keySet.add(key);
    deduped.push(window);
  });

  return deduped.sort((left, right) => {
    const leftStart = parseTimeToMinutes(left.start) ?? 0;
    const rightStart = parseTimeToMinutes(right.start) ?? 0;
    if (leftStart !== rightStart) return leftStart - rightStart;
    return left.period - right.period;
  });
}

export function windowsOverlap(a: CoverageWindow, b: CoverageWindow): boolean {
  const left = toMinuteWindow(a);
  const right = toMinuteWindow(b);
  if (!left || !right) return false;
  return Math.max(left.start, right.start) < Math.min(left.end, right.end);
}

function mergeMinuteWindows(windows: MinuteWindow[]): MinuteWindow[] {
  if (windows.length === 0) return [];

  const sorted = [...windows].sort((left, right) => left.start - right.start);
  const merged: MinuteWindow[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];

    if (current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
      continue;
    }
    merged.push({ ...current });
  }

  return merged;
}

function subtractMinuteWindow(base: MinuteWindow, blocked: MinuteWindow): MinuteWindow[] {
  if (blocked.end <= base.start || blocked.start >= base.end) {
    return [base];
  }

  const result: MinuteWindow[] = [];
  if (blocked.start > base.start) {
    result.push({ start: base.start, end: Math.min(blocked.start, base.end) });
  }
  if (blocked.end < base.end) {
    result.push({ start: Math.max(blocked.end, base.start), end: base.end });
  }
  return result.filter((window) => window.end > window.start);
}

function subtractMinuteWindows(base: MinuteWindow[], blocked: MinuteWindow[]): MinuteWindow[] {
  if (blocked.length === 0) return mergeMinuteWindows(base);

  const blockedMerged = mergeMinuteWindows(blocked);
  let current = mergeMinuteWindows(base);

  blockedMerged.forEach((block) => {
    const next: MinuteWindow[] = [];
    current.forEach((window) => {
      next.push(...subtractMinuteWindow(window, block));
    });
    current = next;
  });

  return mergeMinuteWindows(current);
}

export function subtractCoverageWindows(
  baseWindows: CoverageWindow[],
  blockedWindows: CoverageWindow[],
  profileId: ScheduleProfileId = "secondary"
): CoverageWindow[] {
  const baseMinutes = baseWindows
    .map((window) => toMinuteWindow(window))
    .filter((window): window is MinuteWindow => window !== null);
  const blockedMinutes = blockedWindows
    .map((window) => toMinuteWindow(window))
    .filter((window): window is MinuteWindow => window !== null);

  const available = subtractMinuteWindows(baseMinutes, blockedMinutes);
  return available.map((window, index) => ({
    period: index + 1,
    profileId,
    start: `${Math.floor(window.start / 60)
      .toString()
      .padStart(2, "0")}:${(window.start % 60).toString().padStart(2, "0")}`,
    end: `${Math.floor(window.end / 60)
      .toString()
      .padStart(2, "0")}:${(window.end % 60).toString().padStart(2, "0")}`,
  }));
}

function isMinuteWindowCovered(
  required: MinuteWindow,
  available: MinuteWindow[]
): boolean {
  const mergedAvailable = mergeMinuteWindows(available);
  let cursor = required.start;

  for (const window of mergedAvailable) {
    if (window.end <= cursor) continue;
    if (window.start > cursor) {
      return false;
    }
    cursor = Math.max(cursor, window.end);
    if (cursor >= required.end) return true;
  }

  return cursor >= required.end;
}

export function areCoverageWindowsFullyCovered(
  requiredWindows: CoverageWindow[],
  availableWindows: CoverageWindow[]
): boolean {
  const required = requiredWindows
    .map((window) => toMinuteWindow(window))
    .filter((window): window is MinuteWindow => window !== null);
  const available = availableWindows
    .map((window) => toMinuteWindow(window))
    .filter((window): window is MinuteWindow => window !== null);

  return required.every((window) => isMinuteWindowCovered(window, available));
}

export function isScheduleProfileComplete(profile: ScheduleProfile): boolean {
  if (profile.periodTimes.length === 0) return false;
  if (profile.periodLabels.length !== profile.periodTimes.length) return false;

  return profile.periodTimes.every((period) => {
    const start = parseTimeToMinutes(period.start);
    const end = parseTimeToMinutes(period.end);
    return start !== null && end !== null && end > start;
  });
}
