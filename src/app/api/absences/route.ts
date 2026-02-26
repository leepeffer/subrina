import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { getAbsences, addAbsence, getSemester, getTeacher } from "@/lib/data";
import {
  buildCoverageWindowsForTeacherDate,
  filterCoverageRequiredPeriodsForTeacherDate,
} from "@/lib/schedule";
import { absenceSchema } from "@/lib/validation";
import type { Absence, Period } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET(request: NextRequest) {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const absences = await getAbsences();
  const date = request.nextUrl.searchParams.get("date");
  const status = request.nextUrl.searchParams.get("status");

  let filtered = absences;

  if (date) {
    filtered = filtered.filter((a) => a.date === date);
  }

  if (status) {
    if (status === "unassigned") {
      filtered = filtered.filter((a) => {
        const assignedPeriods = a.assignments
          .filter((asgn) => asgn.status !== "cancelled")
          .flatMap((asgn) => asgn.periods);
        return a.periods.some((p) => !assignedPeriods.includes(p));
      });
    }
  }

  // Sort by date descending, then by reportedAt descending
  filtered.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.reportedAt.localeCompare(a.reportedAt);
  });

  return NextResponse.json(filtered);
}

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const result = absenceSchema.safeParse(body);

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

  const filteredPeriods = filterCoverageRequiredPeriodsForTeacherDate({
    teacher,
    semester,
    date: result.data.date,
    periods: result.data.periods as Period[],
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

  const coverageWindows = buildCoverageWindowsForTeacherDate({
    teacher,
    semester,
    periods: filteredPeriods,
  });

  const now = new Date().toISOString();
  const absence = {
    id: uuid(),
    ...result.data,
    periods: filteredPeriods,
    coverageWindows,
    teacherName: teacher.name,
    assignments: [],
    reportedAt: now,
    updatedAt: now,
  } as Absence;

  await addAbsence(absence);
  return NextResponse.json(absence, { status: 201 });
}
