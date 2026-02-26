import { z } from "zod";
import type { DayOfWeek, Period, ScheduleEntry, TeacherType } from "@/types";
import {
  inferCoverageRequirementFromClassName,
  inferSubjectFromClassName,
} from "@/lib/schedule";
import { normalizePreKPeriodRows } from "@/lib/pre-k-normalization";

const DAY_KEYS: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

const IMPORT_TEACHER_TYPES: TeacherType[] = [
  "secondary_teacher",
  "elementary_teacher",
  "preschool_prek_teacher",
  "teacher_assistant",
  "ell_teacher",
  "specials_teacher",
];
const IMPORT_TEACHER_TYPE_SET = new Set<TeacherType>(IMPORT_TEACHER_TYPES);

const IMPORT_NOTE_START = "[[WEEKLY_AVAILABILITY_IMPORT]]";
const IMPORT_NOTE_END = "[[/WEEKLY_AVAILABILITY_IMPORT]]";

const dayCellSchema = z.object({
  status: z.enum(["BUSY", "AVAILABLE", "HYBRID"]),
  class_name: z.string().nullable().optional(),
});

const periodSchema = z.object({
  period: z.number().int().min(1).max(24),
  monday: dayCellSchema,
  tuesday: dayCellSchema,
  wednesday: dayCellSchema,
  thursday: dayCellSchema,
  friday: dayCellSchema,
});
type ImportedPeriodRow = z.infer<typeof periodSchema>;
type BuiltInMigratedProfile = "secondary" | "elementary";

const LEGACY_PERIOD_MAP_BY_PROFILE: Readonly<
  Record<BuiltInMigratedProfile, Readonly<Record<number, number>>>
> = {
  secondary: {
    1: 1,
    2: 2,
    3: 4,
    4: 5,
    5: 6,
    6: 8,
    7: 9,
    8: 10,
  },
  elementary: {
    1: 1,
    2: 2,
    3: 4,
    4: 5,
    5: 7,
    6: 8,
    7: 10,
    8: 11,
  },
};

const teacherSchema = z.object({
  teacher_id: z.string().trim().min(1).optional(),
  profile_id: z.string().trim().min(1).optional(),
  schedule_profile_id: z.string().trim().min(1).optional(),
  teacher_type: z.string().trim().min(1).optional(),
  teacher_name: z.string().trim().min(1),
  school_year: z.string().trim().optional(),
  grade_info: z.string().trim().optional(),
  subjects: z.array(z.string()).optional(),
  source_file: z.string().trim().optional(),
  periods: z.array(periodSchema),
  warnings: z.array(z.string()).optional(),
  errors: z.array(z.string()).optional(),
  status: z.string().trim().optional(),
});

const rootSchema = z.object({
  teachers: z.array(z.unknown()),
});

export interface WeeklyAvailabilityMappedTeacher {
  row: number;
  teacherName: string;
  externalTeacherId?: string;
  scheduleProfileId?: string;
  teacherType?: TeacherType;
  subjects: string[];
  schedule: ScheduleEntry[];
  schoolYear?: string;
  gradeInfo?: string;
  sourceFile?: string;
}

export interface WeeklyAvailabilityParseResult {
  teachers: WeeklyAvailabilityMappedTeacher[];
  skipped: { row: number; reason: string }[];
  errors: { row: number; error: string }[];
  total: number;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function fileNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const normalized = normalizeWhitespace(value);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(normalized);
  }
  return unique;
}

export function inferScheduleProfileIdFromPeriodCount(
  periodCount: number
): string | undefined {
  if (periodCount === 10) return "secondary";
  if (periodCount === 11) return "elementary";
  if (periodCount === 16) return "pre_k";
  if (periodCount === 17) return "pre_k";
  return undefined;
}

export function resolveImportedScheduleProfileId(params: {
  scheduleProfileId?: string;
  profileId?: string;
  periodCount: number;
}): string | undefined {
  const explicit =
    params.scheduleProfileId?.trim() || params.profileId?.trim() || undefined;
  if (explicit) return explicit;
  return inferScheduleProfileIdFromPeriodCount(params.periodCount);
}

export function normalizeImportedTeacherType(
  teacherType?: string
): TeacherType | undefined {
  const normalized = teacherType?.trim();
  if (!normalized) return undefined;
  return IMPORT_TEACHER_TYPE_SET.has(normalized as TeacherType)
    ? (normalized as TeacherType)
    : undefined;
}

function isBuiltInMigratedProfile(
  scheduleProfileId: string | undefined
): scheduleProfileId is BuiltInMigratedProfile {
  return scheduleProfileId === "secondary" || scheduleProfileId === "elementary";
}

function hasExplicitScheduleProfile(params: {
  scheduleProfileId?: string;
  profileId?: string;
}): boolean {
  return Boolean(params.scheduleProfileId?.trim() || params.profileId?.trim());
}

function isLegacyEightPeriodShape(periods: ImportedPeriodRow[]): boolean {
  if (periods.length !== 8) return false;
  const unique = new Set(periods.map((row) => row.period));
  if (unique.size !== 8) return false;
  return [...unique].every((period) => period >= 1 && period <= 8);
}

export function remapLegacyEightPeriodRows(params: {
  periods: ImportedPeriodRow[];
  scheduleProfileId?: string;
  explicitScheduleProfile: boolean;
}): ImportedPeriodRow[] {
  if (!params.explicitScheduleProfile) return params.periods;
  if (!isBuiltInMigratedProfile(params.scheduleProfileId)) return params.periods;
  if (!isLegacyEightPeriodShape(params.periods)) return params.periods;

  const profileMap = LEGACY_PERIOD_MAP_BY_PROFILE[params.scheduleProfileId];
  const deduped = new Map<number, ImportedPeriodRow>();

  params.periods.forEach((row) => {
    const nextPeriod = profileMap[row.period] ?? row.period;
    if (deduped.has(nextPeriod)) return;
    deduped.set(nextPeriod, { ...row, period: nextPeriod });
  });

  return [...deduped.values()].sort((left, right) => left.period - right.period);
}

function mapSchedule(periods: ImportedPeriodRow[]): ScheduleEntry[] {
  const schedule: ScheduleEntry[] = [];
  for (const periodRow of periods) {
    for (const day of DAY_KEYS) {
      const cell = periodRow[day];
      if (cell.status === "AVAILABLE") continue;
      if (!cell.class_name) continue;

      const className = normalizeWhitespace(cell.class_name);
      if (!className) continue;

      const coverageRequirement =
        cell.status === "HYBRID"
          ? "no_sub_required"
          : inferCoverageRequirementFromClassName(className);

      schedule.push({
        day,
        period: periodRow.period as Period,
        className,
        subject: inferSubjectFromClassName(className),
        coverageRequirement,
      });
    }
  }
  return schedule;
}

export function parseTeacherWeeklyAvailabilityJSON(
  jsonContent: string
): WeeklyAvailabilityParseResult {
  let parsedJSON: unknown;
  try {
    parsedJSON = JSON.parse(jsonContent);
  } catch {
    throw new Error("Invalid JSON syntax");
  }

  const parsedRoot = rootSchema.safeParse(parsedJSON);
  if (!parsedRoot.success) {
    throw new Error("Invalid format: missing top-level teachers array");
  }

  const mappedTeachers: WeeklyAvailabilityMappedTeacher[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const errors: { row: number; error: string }[] = [];

  parsedRoot.data.teachers.forEach((rawTeacher, idx) => {
    const row = idx + 1;
    const parsedTeacher = teacherSchema.safeParse(rawTeacher);

    if (!parsedTeacher.success) {
      const firstIssue = parsedTeacher.error.issues[0];
      errors.push({
        row,
        error: firstIssue
          ? `${firstIssue.path.join(".")}: ${firstIssue.message}`
          : "Invalid teacher entry",
      });
      return;
    }

    const teacher = parsedTeacher.data;
    if (teacher.status && teacher.status.toLowerCase() !== "ok") {
      skipped.push({
        row,
        reason: `Teacher status is ${teacher.status}`,
      });
      return;
    }

    if (teacher.errors && teacher.errors.length > 0) {
      skipped.push({
        row,
        reason: "Teacher row contains parser errors",
      });
      return;
    }

    const resolvedScheduleProfileId = resolveImportedScheduleProfileId({
      scheduleProfileId: teacher.schedule_profile_id,
      profileId: teacher.profile_id,
      periodCount: teacher.periods.length,
    });
    const explicitScheduleProfile = hasExplicitScheduleProfile({
      scheduleProfileId: teacher.schedule_profile_id,
      profileId: teacher.profile_id,
    });
    const normalizedPeriods =
      resolvedScheduleProfileId === "pre_k"
        ? normalizePreKPeriodRows(teacher.periods)
        : teacher.periods;
    const remappedPeriods = remapLegacyEightPeriodRows({
      periods: normalizedPeriods,
      scheduleProfileId: resolvedScheduleProfileId,
      explicitScheduleProfile,
    });

    const schedule = mapSchedule(remappedPeriods);
    if (schedule.length === 0) {
      skipped.push({
        row,
        reason:
          "No busy schedule entries found (skipped to avoid empty schedule overwrite)",
      });
      return;
    }

    mappedTeachers.push({
      row,
      teacherName: normalizeWhitespace(teacher.teacher_name),
      externalTeacherId: teacher.teacher_id?.trim() || undefined,
      scheduleProfileId: resolvedScheduleProfileId,
      teacherType: normalizeImportedTeacherType(teacher.teacher_type),
      subjects: dedupeStrings(teacher.subjects ?? []),
      schedule,
      schoolYear: teacher.school_year?.trim() || undefined,
      gradeInfo: teacher.grade_info?.trim() || undefined,
      sourceFile: teacher.source_file?.trim() || undefined,
    });
  });

  return {
    teachers: mappedTeachers,
    skipped,
    errors,
    total: parsedRoot.data.teachers.length,
  };
}

export function buildWeeklyAvailabilityImportNote(params: {
  schoolYear?: string;
  gradeInfo?: string;
  sourceFile?: string;
}): string {
  const lines: string[] = ["Imported Schedule (JSON)"];
  if (params.schoolYear) lines.push(`Year: ${params.schoolYear}`);
  if (params.gradeInfo) lines.push(`Grade/Homeroom: ${params.gradeInfo}`);
  if (params.sourceFile) lines.push(`Source: ${fileNameFromPath(params.sourceFile)}`);

  if (lines.length === 1) {
    return "";
  }

  return [IMPORT_NOTE_START, ...lines, IMPORT_NOTE_END].join("\n");
}

export function mergeWeeklyAvailabilityNote(
  existingNotes: string,
  importBlock: string
): string {
  const blockRegex = new RegExp(
    `${IMPORT_NOTE_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${IMPORT_NOTE_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n?`,
    "g"
  );

  const legacyPlainBlockRegex =
    /(?:^|\n)Imported (?:Schedule \(JSON\)|from weekly availability JSON\.?)\n(?:Year:.*\n|School Year:.*\n)?(?:Grade\/Homeroom:.*\n|Grade Info:.*\n)?(?:Source:.*\n|Source File:.*\n?)?/gi;

  const cleaned = existingNotes
    .replace(blockRegex, "")
    .replace(legacyPlainBlockRegex, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!importBlock) return cleaned;
  if (!cleaned) return importBlock;
  return `${cleaned}\n\n${importBlock}`;
}
