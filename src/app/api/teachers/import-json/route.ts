import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { getSemester, getTeachers, saveTeachers } from "@/lib/data";
import { listScheduleProfileIds } from "@/lib/bell-schedules";
import type { Teacher, TeacherType } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { inferTeacherTypeFromLegacyTeacher } from "@/lib/teacher-types";
import {
  buildWeeklyAvailabilityImportNote,
  mergeWeeklyAvailabilityNote,
  parseTeacherWeeklyAvailabilityJSON,
} from "@/lib/teacher-weekly-availability";
import { getSubjectCatalog } from "@/lib/subject-catalog";
import {
  canonicalizeScheduleEntries,
  summarizeCanonicalizationWarning,
} from "@/lib/subject-canonicalization";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

type ImportMode = "upsert" | "create" | "update";

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function findMatchesByExternalTeacherId(
  teachers: Teacher[],
  externalTeacherId: string
): Teacher[] {
  return teachers.filter((teacher) => teacher.externalTeacherId === externalTeacherId);
}

function findMatchesByName(teachers: Teacher[], teacherName: string): Teacher[] {
  const normalizedName = normalize(teacherName);
  return teachers.filter((teacher) => normalize(teacher.name) === normalizedName);
}

function resolveExistingTeacher(
  teachers: Teacher[],
  incoming: { teacherName: string; externalTeacherId?: string }
): { match: Teacher | null; ambiguous: boolean } {
  if (incoming.externalTeacherId) {
    const matchesById = findMatchesByExternalTeacherId(
      teachers,
      incoming.externalTeacherId
    );
    if (matchesById.length > 1) return { match: null, ambiguous: true };
    if (matchesById.length === 1) return { match: matchesById[0], ambiguous: false };
  }

  const matchesByName = findMatchesByName(teachers, incoming.teacherName);
  if (matchesByName.length > 1) return { match: null, ambiguous: true };
  if (matchesByName.length === 1) return { match: matchesByName[0], ambiguous: false };
  return { match: null, ambiguous: false };
}

export function mapTeacherTypeFromProfile(profileId: string): TeacherType {
  if (profileId === "pre_k") return "preschool_prek_teacher";
  if (profileId === "elementary") return "elementary_teacher";
  return "secondary_teacher";
}

export function resolveCreatedTeacherType(params: {
  importedTeacherType?: TeacherType;
  scheduleProfileId: string;
}): TeacherType {
  return (
    params.importedTeacherType ??
    mapTeacherTypeFromProfile(params.scheduleProfileId)
  );
}

export function validateImportedScheduleProfileId(
  scheduleProfileId: string | undefined,
  validScheduleProfileIds: Set<string>
): string | null {
  if (!scheduleProfileId) {
    return "Could not resolve schedule profile. Add schedule_profile_id/profile_id, or use 10, 11, 16, or 17 periods for inference (8-period imports require explicit profile).";
  }
  if (!validScheduleProfileIds.has(scheduleProfileId)) {
    return `Unknown schedule profile "${scheduleProfileId}"`;
  }
  return null;
}

export function resolveUpdatedTeacherType(
  existingTeacher: Pick<Teacher, "teacherType"> & { isTeacherAssistant?: boolean }
): TeacherType {
  return (
    existingTeacher.teacherType ??
    inferTeacherTypeFromLegacyTeacher(existingTeacher)
  );
}

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const jsonContent = body?.jsonContent;
  const mode = body?.mode as ImportMode;

  if (!jsonContent || typeof jsonContent !== "string") {
    return NextResponse.json(
      { error: "Missing or invalid jsonContent" },
      { status: 400 }
    );
  }

  if (!["upsert", "create", "update"].includes(mode)) {
    return NextResponse.json(
      { error: "Invalid mode (must be upsert, create, or update)" },
      { status: 400 }
    );
  }

  let parsed;
  try {
    parsed = parseTeacherWeeklyAvailabilityJSON(jsonContent);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Invalid teacher weekly availability JSON",
      },
      { status: 400 }
    );
  }

  const [existingTeachers, semester] = await Promise.all([
    getTeachers(),
    getSemester(),
  ]);
  const subjectCatalog = await getSubjectCatalog();
  const finalSubjectCatalog = subjectCatalog.subjects;
  const validScheduleProfileIds = new Set(listScheduleProfileIds(semester));
  const finalTeachers = [...existingTeachers];
  const created: Teacher[] = [];
  const updated: Teacher[] = [];
  const skipped = [...parsed.skipped];
  const errors = [...parsed.errors];
  const warnings: string[] = [];

  for (const importedTeacher of parsed.teachers) {
    try {
      const existing = resolveExistingTeacher(finalTeachers, importedTeacher);

      if (existing.ambiguous) {
        skipped.push({
          row: importedTeacher.row,
          reason: "Ambiguous match (multiple teachers found)",
        });
        continue;
      }

      const resolvedScheduleProfileId = importedTeacher.scheduleProfileId;
      const profileError = validateImportedScheduleProfileId(
        resolvedScheduleProfileId,
        validScheduleProfileIds
      );
      if (profileError) {
        skipped.push({
          row: importedTeacher.row,
          reason: profileError,
        });
        continue;
      }
      const verifiedScheduleProfileId = resolvedScheduleProfileId as string;

      const matchedTeacher = existing.match;
      const noteBlock = buildWeeklyAvailabilityImportNote({
        schoolYear: importedTeacher.schoolYear,
        gradeInfo: importedTeacher.gradeInfo,
        sourceFile: importedTeacher.sourceFile,
      });
      const canonicalizedSchedule = canonicalizeScheduleEntries(
        importedTeacher.schedule,
        finalSubjectCatalog
      );
      const canonicalWarning = summarizeCanonicalizationWarning({
        stats: canonicalizedSchedule.stats,
        context: `Import row ${importedTeacher.row}`,
      });
      if (canonicalWarning) warnings.push(canonicalWarning);

      if (matchedTeacher && mode !== "create") {
        const mergedTeacher: Teacher = {
          ...matchedTeacher,
          name: importedTeacher.teacherName,
          teacherType: resolveUpdatedTeacherType(matchedTeacher),
          externalTeacherId:
            importedTeacher.externalTeacherId ?? matchedTeacher.externalTeacherId,
          scheduleProfileId: verifiedScheduleProfileId,
          schedule: canonicalizedSchedule.schedule,
          subjects: matchedTeacher.subjects,
          notes: mergeWeeklyAvailabilityNote(matchedTeacher.notes, noteBlock),
          updatedAt: new Date().toISOString(),
        };

        const idx = finalTeachers.findIndex((teacher) => teacher.id === matchedTeacher.id);
        if (idx !== -1) finalTeachers[idx] = mergedTeacher;
        updated.push(mergedTeacher);
        continue;
      }

      if (!matchedTeacher && mode !== "update") {
        const now = new Date().toISOString();
        const newTeacher: Teacher = {
          id: uuid(),
          externalTeacherId: importedTeacher.externalTeacherId,
          name: importedTeacher.teacherName,
          nickname: "",
          email: "",
          phone: "",
          teacherType: resolveCreatedTeacherType({
            importedTeacherType: importedTeacher.teacherType,
            scheduleProfileId: verifiedScheduleProfileId,
          }),
          scheduleProfileId: verifiedScheduleProfileId,
          subjects: [],
          schedule: canonicalizedSchedule.schedule,
          availabilityPreferences: { preferNot: [], preferYes: [] },
          maxSubsPerWeek: 5,
          notes: noteBlock,
          createdAt: now,
          updatedAt: now,
        };

        finalTeachers.push(newTeacher);
        created.push(newTeacher);
        continue;
      }

      skipped.push({
        row: importedTeacher.row,
        reason: matchedTeacher
          ? "Teacher exists (create mode)"
          : "Teacher not found (update mode)",
      });
    } catch (error) {
      errors.push({
        row: importedTeacher.row,
        error: error instanceof Error ? error.message : "Unknown import error",
      });
    }
  }

  await saveTeachers(finalTeachers);

  return NextResponse.json({
    created: created.length,
    updated: updated.length,
    skipped,
    errors,
    warnings,
    total: parsed.total,
  });
}
