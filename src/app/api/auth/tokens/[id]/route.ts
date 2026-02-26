import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { revokeUserApiToken } from "@/lib/api-tokens";
import {
  isDemoReadOnlyMode,
  isDemoTokenManagementDisabled,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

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

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (isDemoTokenManagementDisabled()) {
    return featureDisabledResponse("token_management");
  }
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  const sessionError = requireSessionAuth(auth);
  if (sessionError) return sessionError;

  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "Missing token id" }, { status: 400 });
  }

  const result = await revokeUserApiToken(auth.user!.uid, id);
  if (result === "not_found") {
    return NextResponse.json({ error: "Token not found" }, { status: 404 });
  }
  if (result === "forbidden") {
    return NextResponse.json({ error: "Token does not belong to you" }, { status: 403 });
  }

  return NextResponse.json({
    ok: true,
    alreadyRevoked: result === "already_revoked",
  });
}
