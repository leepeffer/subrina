import { NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import {
  generateLinkCode,
  getLinkStatusForUser,
  unlinkTelegram,
} from "@/lib/telegram/link";
import {
  isDemoReadOnlyMode,
  isDemoTelegramDisabled,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

function requireSessionAuth(
  auth: Awaited<ReturnType<typeof verifyApiRequest>>
) {
  if (!auth.authorized || !auth.user) return auth.response;
  if (auth.authMethod !== "session") {
    return NextResponse.json(
      { error: "Session authentication required" },
      { status: 403 }
    );
  }
  return null;
}

export async function GET() {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");

  const auth = await verifyApiRequest();
  const sessionError = requireSessionAuth(auth);
  if (sessionError) return sessionError;

  const status = await getLinkStatusForUser(auth.user!.uid);
  return NextResponse.json(status);
}

export async function POST() {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  const sessionError = requireSessionAuth(auth);
  if (sessionError) return sessionError;

  const result = await generateLinkCode(auth.user!.uid);
  return NextResponse.json(result, { status: 201 });
}

export async function DELETE() {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  const sessionError = requireSessionAuth(auth);
  if (sessionError) return sessionError;

  const removed = await unlinkTelegram(auth.user!.uid);
  return NextResponse.json({ ok: true, wasLinked: removed });
}
