import { NextRequest, NextResponse } from "next/server";
import { getAbsence, updateAbsence, deleteAbsence } from "@/lib/data";
import { verifyApiRequest } from "@/lib/api-auth";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  const absence = await getAbsence(id);
  if (!absence) {
    return NextResponse.json({ error: "Absence not found" }, { status: 404 });
  }
  return NextResponse.json(absence);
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
  const updated = await updateAbsence(id, body);
  if (!updated) {
    return NextResponse.json({ error: "Absence not found" }, { status: 404 });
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
  const deleted = await deleteAbsence(id);
  if (!deleted) {
    return NextResponse.json({ error: "Absence not found" }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}
