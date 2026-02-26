import { NextRequest, NextResponse } from "next/server";
import { getAbsence, getTeacher, updateAbsence } from "@/lib/data";
import { assignmentReassignSchema } from "@/lib/validation";
import { verifyApiRequest } from "@/lib/api-auth";
import { AssignmentConflictError, reassignPeriodOnAbsence } from "@/lib/assignments";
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
  const result = assignmentReassignSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  const subTeacher = await getTeacher(result.data.toSubTeacherId);
  if (!subTeacher) {
    return NextResponse.json(
      { error: "Substitute teacher not found" },
      { status: 404 }
    );
  }

  try {
    const reassigned = await reassignPeriodOnAbsence({
      absence,
      fromAssignmentId: result.data.fromAssignmentId,
      period: result.data.period as Period,
      toSubTeacher: subTeacher,
      notificationMethod: result.data.notificationMethod ?? [],
    });

    const updatedAbsence = await updateAbsence(id, {
      assignments: reassigned.assignments,
    });

    if (!updatedAbsence) {
      return NextResponse.json({ error: "Absence not found" }, { status: 404 });
    }

    return NextResponse.json({
      assignments: updatedAbsence.assignments,
      period: reassigned.period,
      fromAssignmentId: reassigned.fromAssignmentId,
      toSubTeacherId: reassigned.toSubTeacherId,
      mergedIntoExisting: reassigned.mergedIntoExisting,
    });
  } catch (error) {
    if (error instanceof AssignmentConflictError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    return NextResponse.json(
      { error: "Failed to reassign period" },
      { status: 500 }
    );
  }
}
