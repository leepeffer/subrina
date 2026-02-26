import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { getSubjectCatalog, saveSubjectCatalog } from "@/lib/subject-catalog";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET() {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const settings = await getSubjectCatalog();
  return NextResponse.json(settings);
}

export async function PUT(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const body = (await request.json().catch(() => ({}))) as { subjects?: unknown };
  const subjects = Array.isArray(body.subjects) ? body.subjects : [];

  const saved = await saveSubjectCatalog({
    subjects,
    updatedBy: auth.user.email,
  });

  return NextResponse.json(saved);
}
