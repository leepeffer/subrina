import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { createUserApiToken, listUserApiTokens } from "@/lib/api-tokens";
import {
  isDemoReadOnlyMode,
  isDemoTokenManagementDisabled,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

function validateLabel(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const label = input.trim();
  if (!label) return null;
  if (label.length > 80) return null;
  return label;
}

function requireSessionAuth(auth: Awaited<ReturnType<typeof verifyApiRequest>>) {
  if (!auth.authorized || !auth.user) return auth.response;
  if (auth.authMethod !== "session") {
    return NextResponse.json(
      { error: "Session authentication required for token management" },
      { status: 403 }
    );
  }
  return null;
}

export async function GET() {
  if (isDemoTokenManagementDisabled()) {
    return featureDisabledResponse("token_management");
  }

  const auth = await verifyApiRequest();
  const sessionError = requireSessionAuth(auth);
  if (sessionError) return sessionError;

  const tokens = await listUserApiTokens(auth.user!.uid);
  return NextResponse.json({ tokens });
}

export async function POST(request: NextRequest) {
  if (isDemoTokenManagementDisabled()) {
    return featureDisabledResponse("token_management");
  }
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  const sessionError = requireSessionAuth(auth);
  if (sessionError) return sessionError;

  const body = (await request.json().catch(() => ({}))) as { label?: unknown };
  const label = validateLabel(body.label);
  if (!label) {
    return NextResponse.json(
      { error: "Invalid label. Use 1-80 characters." },
      { status: 400 }
    );
  }

  const created = await createUserApiToken(auth.user!.uid, label);
  return NextResponse.json(
    {
      token: created.token,
      tokenSummary: created.summary,
    },
    { status: 201 }
  );
}
