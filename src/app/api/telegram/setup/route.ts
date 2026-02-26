import { NextRequest, NextResponse } from "next/server";
import {
  getWebhookInfo,
  setWebhookUrl,
  type TelegramApiResponse,
  type TelegramWebhookInfo,
} from "@/lib/telegram/api";
import { verifyApiRequest } from "@/lib/api-auth";
import { getTelegramSecrets } from "@/lib/telegram/secrets";
import {
  isDemoReadOnlyMode,
  isDemoTelegramDisabled,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function getConfiguredAdminEmails(): string[] {
  return (process.env.TELEGRAM_WEBHOOK_ADMIN_EMAILS || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Unknown error";
}

function resolveBaseUrl(
  request: NextRequest,
  bodyBaseUrl?: string
): { baseUrl?: string; error?: string } {
  const configuredBaseUrl = process.env.APP_BASE_URL?.trim();

  if (isProduction()) {
    if (!configuredBaseUrl) {
      return { error: "APP_BASE_URL is not configured for production." };
    }
    return { baseUrl: normalizeBaseUrl(configuredBaseUrl) };
  }

  if (bodyBaseUrl?.trim()) {
    return { baseUrl: normalizeBaseUrl(bodyBaseUrl.trim()) };
  }

  if (configuredBaseUrl) {
    return { baseUrl: normalizeBaseUrl(configuredBaseUrl) };
  }

  return {
    baseUrl: normalizeBaseUrl(
      `${request.nextUrl.protocol}//${request.nextUrl.host}`
    ),
  };
}

async function requireWebhookAdminSession() {
  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return { response: auth.response };

  if (auth.authMethod !== "session") {
    return {
      response: NextResponse.json(
        { error: "Session authentication required for webhook setup." },
        { status: 403 }
      ),
    };
  }

  const admins = getConfiguredAdminEmails();
  if (admins.length === 0) {
    return {
      response: NextResponse.json(
        { error: "TELEGRAM_WEBHOOK_ADMIN_EMAILS is not configured." },
        { status: 500 }
      ),
    };
  }

  if (!admins.includes(auth.user.email.toLowerCase())) {
    return {
      response: NextResponse.json(
        { error: "Missing admin permission for Telegram webhook setup." },
        { status: 403 }
      ),
    };
  }

  return { user: auth.user };
}

function buildTelegramErrorResponse<T>(
  response: TelegramApiResponse<T>
): NextResponse {
  return NextResponse.json(
    {
      error: response.description || "Telegram API request failed.",
      telegramResponse: response,
    },
    { status: 502 }
  );
}

export async function GET(request: NextRequest) {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");

  const auth = await requireWebhookAdminSession();
  if (auth.response) return auth.response;

  const resolvedBaseUrl = resolveBaseUrl(request);
  if (resolvedBaseUrl.error) {
    return NextResponse.json({ error: resolvedBaseUrl.error }, { status: 500 });
  }

  try {
    await getTelegramSecrets();
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }

  const telegramResponse = await getWebhookInfo();
  if (!telegramResponse.ok || !telegramResponse.result) {
    return buildTelegramErrorResponse<TelegramWebhookInfo>(telegramResponse);
  }

  return NextResponse.json({
    ok: true,
    expectedWebhookUrl: `${resolvedBaseUrl.baseUrl}/api/telegram/webhook`,
    webhook: telegramResponse.result,
    telegramResponse,
  });
}

export async function POST(request: NextRequest) {
  if (isDemoTelegramDisabled()) return featureDisabledResponse("telegram");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await requireWebhookAdminSession();
  if (auth.response) return auth.response;

  const body = (await request.json().catch(() => ({}))) as {
    baseUrl?: string;
  };

  const resolvedBaseUrl = resolveBaseUrl(request, body.baseUrl);
  if (resolvedBaseUrl.error) {
    return NextResponse.json({ error: resolvedBaseUrl.error }, { status: 500 });
  }

  let webhookSecret: string;
  try {
    webhookSecret = (await getTelegramSecrets()).webhookSecret;
  } catch (error) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }

  const webhookUrl = `${resolvedBaseUrl.baseUrl}/api/telegram/webhook`;
  const telegramResponse = await setWebhookUrl(webhookUrl, webhookSecret);
  if (!telegramResponse.ok) {
    return buildTelegramErrorResponse<true>(telegramResponse);
  }

  return NextResponse.json({ ok: true, webhookUrl, telegramResponse });
}
