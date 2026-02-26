import { NextRequest, NextResponse } from "next/server";
import { handleTelegramUpdate } from "@/lib/telegram/handlers";
import type { TelegramUpdate } from "@/lib/telegram/types";
import { getTelegramSecrets } from "@/lib/telegram/secrets";
import { markUpdateProcessed } from "@/lib/telegram/idempotency";
import { timingSafeEqual } from "node:crypto";
import { isDemoTelegramDisabled } from "@/lib/demo-mode";
import { featureDisabledResponse } from "@/lib/demo-responses";

function safeEqual(value: string, expected: string): boolean {
  const valueBuffer = Buffer.from(value, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (valueBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(valueBuffer, expectedBuffer);
}

export async function POST(request: NextRequest) {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");

  const incomingSecret = request.headers.get("x-telegram-bot-api-secret-token");
  let webhookSecret: string;
  try {
    webhookSecret = (await getTelegramSecrets()).webhookSecret;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("Failed to load Telegram webhook secret:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  if (!incomingSecret || !safeEqual(incomingSecret, webhookSecret)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const update = (await request.json()) as TelegramUpdate;
  if (typeof update.update_id !== "number") {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const mark = await markUpdateProcessed(update.update_id);
  if (mark === "duplicate") {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  // Process synchronously — Firestore calls are fast enough
  // that we stay well within Telegram's timeout
  await handleTelegramUpdate(update);

  return NextResponse.json({ ok: true });
}
