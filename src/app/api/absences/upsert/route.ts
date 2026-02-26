import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { verifyApiRequest } from "@/lib/api-auth";
import { absenceUpsertSchema } from "@/lib/validation";
import {
  buildCoverageWindowsForTeacherDate,
  filterCoverageRequiredPeriodsForTeacherDate,
} from "@/lib/schedule";
import { normalizePeriodListForProfile } from "@/lib/pre-k-normalization";
import {
  addAbsence,
  findAbsencesByTeacherAndDate,
  getSemester,
  getTeacher,
  updateAbsence,
} from "@/lib/data";
import type { Absence, Period } from "@/types";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export function normalizePeriodsForUpsert(value: unknown): Period[] {
  if (!Array.isArray(value)) return [];
  return value.filter((period): period is Period =>
    typeof period === "number" && Number.isInteger(period) && period >= 1 && period <= 24
  );
}

export function mergePeriodsForTeacherProfile(params: {
  existing: unknown;
  incoming: unknown;
  scheduleProfileId?: string;
  teacherType?: string;
}): Period[] {
  const left = normalizePeriodsForUpsert(params.existing);
  const right = normalizePeriodsForUpsert(params.incoming);
  const merged = [...new Set([...left, ...right])]
    .sort((a, b) => a - b) as Period[];
  const profileId =
    params.scheduleProfileId === "pre_k" ||
    params.teacherType === "preschool_prek_teacher"
      ? "pre_k"
      : params.scheduleProfileId;
  return normalizePeriodListForProfile(profileId, merged);
}

function normalizeNote(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function mergeNotes(existing: unknown, incoming: unknown): string {
  const values = [normalizeNote(existing), normalizeNote(incoming)].filter(Boolean);
  return [...new Set(values)].join(" | ");
}

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const result = absenceUpsertSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  const teacher = await getTeacher(result.data.teacherId);
  if (!teacher) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }
  const semester = await getSemester();

  const requestedPeriods = result.data.periods as Period[];
  const filteredPeriods = filterCoverageRequiredPeriodsForTeacherDate({
    teacher,
    semester,
    date: result.data.date,
    periods: requestedPeriods,
  });
  const coverageWindows = buildCoverageWindowsForTeacherDate({
    teacher,
    semester,
    periods: filteredPeriods,
  });

  if (filteredPeriods.length === 0) {
    return NextResponse.json(
      {
        error:
          "Selected periods do not require substitute coverage for this teacher.",
      },
      { status: 400 }
    );
  }

  const existing = await findAbsencesByTeacherAndDate(
    result.data.teacherId,
    result.data.date
  );

  const now = new Date().toISOString();

  if (existing.length > 0) {
    const target = existing[0];
    const mergedPeriods = mergePeriodsForTeacherProfile({
      existing: target.periods,
      incoming: filteredPeriods,
      scheduleProfileId: teacher.scheduleProfileId,
      teacherType: teacher.teacherType,
    });
    const mergedCoverageWindows = buildCoverageWindowsForTeacherDate({
      teacher,
      semester,
      periods: mergedPeriods,
    });
    const updated = await updateAbsence(target.id, {
      periods: mergedPeriods,
      coverageWindows: mergedCoverageWindows,
      subjectNeeded: result.data.subjectNeeded,
      className: result.data.className,
      room: result.data.room,
      notes: mergeNotes(target.notes, result.data.notes),
      updatedAt: now,
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Failed to update absence" },
        { status: 500 }
      );
    }

    return NextResponse.json({ action: "updated", absence: updated });
  }

  const absence: Absence = {
    id: uuid(),
    teacherId: result.data.teacherId,
    teacherName: teacher.name,
    date: result.data.date,
    periods: filteredPeriods,
    coverageWindows,
    subjectNeeded: result.data.subjectNeeded,
    className: result.data.className,
    ...(result.data.room ? { room: result.data.room } : {}),
    assignments: [],
    notes: result.data.notes,
    reportedAt: now,
    updatedAt: now,
  };

  await addAbsence(absence);
  return NextResponse.json({ action: "created", absence }, { status: 201 });
}
