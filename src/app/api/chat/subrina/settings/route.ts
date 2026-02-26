import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { chatSettingsSchema } from "@/lib/validation";
import {
  getSubrinaChatSettings,
  saveSubrinaChatSettings,
} from "@/lib/subrina/chat-config";
import {
  isDemoAIDisabled,
  isDemoReadOnlyMode,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

export async function GET() {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const settings = await getSubrinaChatSettings();
  return NextResponse.json(settings);
}

export async function PUT(request: NextRequest) {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const body = (await request.json().catch(() => ({}))) as unknown;
  const parsed = chatSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const settings = await saveSubrinaChatSettings(parsed.data, auth.user.email);
  return NextResponse.json(settings);
}
