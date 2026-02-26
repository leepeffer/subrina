import { NextRequest, NextResponse } from "next/server";
import { matchRequestSchema } from "@/lib/validation";
import { findAvailableSubs } from "@/lib/matching";
import type { MatchRequest } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";

export async function POST(request: NextRequest) {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const result = matchRequestSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const matches = await findAvailableSubs(result.data as MatchRequest);
    return NextResponse.json(matches);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Matching failed";
    if (message.toLowerCase().includes("unknown schedule profile")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
