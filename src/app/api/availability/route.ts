import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { availabilityRequestSchema } from "@/lib/validation";
import { findAvailableTeachers } from "@/lib/matching";
import type { AvailabilityRequest } from "@/types";

export async function POST(request: NextRequest) {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const result = availabilityRequestSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const candidates = await findAvailableTeachers(
      result.data as AvailabilityRequest
    );
    return NextResponse.json(candidates);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to resolve availability";
    if (message.toLowerCase().includes("ambiguous across schedules")) {
      return NextResponse.json(
        {
          error: message,
          requiredProfileIds: ["secondary", "elementary", "pre_k"],
        },
        { status: 400 }
      );
    }
    if (message.toLowerCase().includes("unknown schedule profile")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
