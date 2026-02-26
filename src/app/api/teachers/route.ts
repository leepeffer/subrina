import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { getTeachers, addTeacher, getSemester } from "@/lib/data";
import { teacherSchema } from "@/lib/validation";
import { listScheduleProfileIds } from "@/lib/bell-schedules";
import type { Teacher } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { getSubjectCatalog } from "@/lib/subject-catalog";
import { canonicalizeScheduleEntries } from "@/lib/subject-canonicalization";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET(request: NextRequest) {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const teachers = await getTeachers();
  const search = request.nextUrl.searchParams.get("search")?.toLowerCase();
  const subject =
    request.nextUrl.searchParams.get("cannotSubject") ??
    request.nextUrl.searchParams.get("subject");

  let filtered = teachers;
  if (search) {
    filtered = filtered.filter(
      (t) =>
        t.name.toLowerCase().includes(search) ||
        t.email.toLowerCase().includes(search)
    );
  }
  if (subject) {
    filtered = filtered.filter((t) => t.subjects.includes(subject));
  }

  filtered.sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json(filtered);
}

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const result = teacherSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  if (result.data.scheduleProfileId) {
    const semester = await getSemester();
    const validProfileIds = new Set(listScheduleProfileIds(semester));
    if (!validProfileIds.has(result.data.scheduleProfileId)) {
      return NextResponse.json(
        { error: `Unknown schedule profile "${result.data.scheduleProfileId}".` },
        { status: 400 }
      );
    }
  }

  const subjectCatalog = await getSubjectCatalog();
  const canonicalizedSchedule = canonicalizeScheduleEntries(
    result.data.schedule,
    subjectCatalog.subjects
  ).schedule;

  const now = new Date().toISOString();
  const teacher = {
    id: uuid(),
    ...result.data,
    schedule: canonicalizedSchedule,
    createdAt: now,
    updatedAt: now,
  } as Teacher;

  await addTeacher(teacher);
  return NextResponse.json(teacher, { status: 201 });
}
