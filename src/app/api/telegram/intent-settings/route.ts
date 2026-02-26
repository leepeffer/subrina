import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyApiRequest } from "@/lib/api-auth";
import {
  getTelegramIntentAISettings,
  saveTelegramIntentAISettings,
} from "@/lib/ai/telegram-intent-config";
import {
  isDemoReadOnlyMode,
  isDemoTelegramDisabled,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

const providerSchema = z.enum(["openrouter", "openai", "anthropic"]);
const reasoningLevelSchema = z.enum(["off", "low", "medium", "high"]);

const updateSchema = z.object({
  enabled: z.boolean().optional(),
  generalAgentEnabled: z.boolean().optional(),
  provider: providerSchema.nullable().optional(),
  model: z.string().max(120).optional(),
  reasoningLevel: reasoningLevelSchema.optional(),
  minConfidence: z.number().min(0).max(1).optional(),
  timeoutMs: z.number().int().min(1000).max(60000).optional(),
  maxOccurrences: z.number().int().min(1).max(100).optional(),
});

export async function GET() {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const settings = await getTelegramIntentAISettings();
  return NextResponse.json(settings);
}

export async function PUT(request: NextRequest) {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const body = (await request.json().catch(() => ({}))) as unknown;
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const settings = await saveTelegramIntentAISettings(
    {
      ...parsed.data,
      model: parsed.data.model?.trim() ?? "",
    },
    auth.user.email
  );

  return NextResponse.json(settings);
}
