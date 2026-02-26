import { NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { getSubrinaChatSettings } from "@/lib/subrina/chat-config";
import {
  clearSubrinaChatThread,
  getSubrinaChatThreadState,
} from "@/lib/subrina/chat-store";
import {
  isDemoAIDisabled,
  isDemoReadOnlyMode,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET() {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const settings = await getSubrinaChatSettings();
  const state = await getSubrinaChatThreadState(
    auth.user.uid,
    settings.retentionDays
  );

  return NextResponse.json({
    settings,
    thread: state.thread,
    messages: state.messages,
  });
}

export async function DELETE() {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  await clearSubrinaChatThread(auth.user.uid);
  return NextResponse.json({ ok: true });
}
