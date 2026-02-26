import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import {
  deleteUserOpenAICredentials,
  getUserOpenAICredentialStatus,
  setUserOpenAIAPIKey,
} from "@/lib/ai/user-openai-auth";
import { getOpenAIOAuthConfig } from "@/lib/ai/openai-oauth-config";
import {
  isDemoAIDisabled,
  isDemoReadOnlyMode,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

function isOAuthConfigured(): boolean {
  try {
    getOpenAIOAuthConfig();
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const status = await getUserOpenAICredentialStatus(auth.user.uid);

  return NextResponse.json({
    ...status,
    oauthConfigured: isOAuthConfigured(),
  });
}

export async function PUT(request: NextRequest) {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const body = (await request.json().catch(() => ({}))) as {
    apiKey?: unknown;
  };
  const apiKey =
    typeof body.apiKey === "string" ? body.apiKey.trim() : "";

  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing API key." },
      { status: 400 }
    );
  }

  await setUserOpenAIAPIKey(auth.user.uid, apiKey);

  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  await deleteUserOpenAICredentials(auth.user.uid);
  return NextResponse.json({ ok: true });
}
