import { NextRequest, NextResponse } from "next/server";
import { getAbsence, updateAbsence } from "@/lib/data";
import { assignmentRemoveSchema } from "@/lib/validation";
import { verifyApiRequest } from "@/lib/api-auth";
import { AssignmentConflictError, removePeriodsFromAbsence } from "@/lib/assignments";
import type { Period } from "@/types";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  const absence = await getAbsence(id);
  if (!absence) {
    return NextResponse.json({ error: "Absence not found" }, { status: 404 });
  }

  const body = await request.json();
  const result = assignmentRemoveSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const removal = removePeriodsFromAbsence({
      absence,
      assignmentId: result.data.assignmentId,
      ...(result.data.periods
        ? { periods: result.data.periods as Period[] }
        : {}),
    });

    const updatedAbsence = await updateAbsence(id, {
      assignments: removal.assignments,
    });

    if (!updatedAbsence) {
      return NextResponse.json({ error: "Absence not found" }, { status: 404 });
    }

    return NextResponse.json({
      assignments: updatedAbsence.assignments,
      removedPeriods: removal.removedPeriods,
      removedAssignmentId: removal.removedAssignmentId,
      deletedAssignmentRow: removal.deletedAssignmentRow,
    });
  } catch (error) {
    if (error instanceof AssignmentConflictError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    return NextResponse.json(
      { error: "Failed to remove assignment" },
      { status: 500 }
    );
  }
}
