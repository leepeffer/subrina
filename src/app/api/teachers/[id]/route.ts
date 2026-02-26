import { NextRequest, NextResponse } from "next/server";
import { getTeacher, updateTeacher, deleteTeacher, getSemester } from "@/lib/data";
import { teacherSchema } from "@/lib/validation";
import { listScheduleProfileIds } from "@/lib/bell-schedules";
import type { Teacher } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { getSubjectCatalog } from "@/lib/subject-catalog";
import { canonicalizeScheduleEntries } from "@/lib/subject-canonicalization";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  const teacher = await getTeacher(id);
  if (!teacher) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }
  return NextResponse.json(teacher);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const { id } = await params;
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

  const updated = await updateTeacher(id, {
    ...(result.data as Partial<Teacher>),
    schedule: canonicalizedSchedule,
  });
  if (!updated) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }
  return NextResponse.json(updated);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  const deleted = await deleteTeacher(id);
  if (!deleted) {
    return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
