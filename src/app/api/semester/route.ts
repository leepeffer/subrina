import { NextRequest, NextResponse } from "next/server";
import { getSemester, saveSemester } from "@/lib/data";
import { semesterSchema } from "@/lib/validation";
import type { SemesterConfig } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET() {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const semester = await getSemester();
  return NextResponse.json(semester);
}

export async function PUT(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const result = semesterSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  await saveSemester(result.data as SemesterConfig);
  const saved = await getSemester();
  return NextResponse.json(saved);
}
