import type { InlineKeyboardMarkup } from "./types";
import { getTelegramSecrets } from "./secrets";

export interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

export interface TelegramWebhookInfo {
  url: string;
  has_custom_certificate: boolean;
  pending_update_count: number;
  ip_address?: string;
  last_error_date?: number;
  last_error_message?: string;
  last_synchronization_error_date?: number;
  max_connections?: number;
  allowed_updates?: string[];
}

async function apiUrl(method: string): Promise<string> {
  const { botToken } = await getTelegramSecrets();
  return `https://api.telegram.org/bot${botToken}/${method}`;
}

async function callTelegram<T>(
  method: string,
  body: Record<string, unknown>
): Promise<TelegramApiResponse<T>> {
  const res = await fetch(await apiUrl(method), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => null)) as
    | TelegramApiResponse<T>
    | null;

  if (!res.ok) {
    console.error(`Telegram API error [${method}]:`, data ?? "(non-json response)");
  }

  if (!data) {
    return {
      ok: false,
      description: `Telegram API returned a non-JSON response for ${method}.`,
    };
  }

  return data;
}

export async function sendMessage(
  chatId: number,
  text: string,
  options?: {
    replyMarkup?: InlineKeyboardMarkup;
    parseMode?: "HTML" | "MarkdownV2";
  }
): Promise<void> {
  await callTelegram("sendMessage", {
    chat_id: chatId,
    text,
    ...(options?.parseMode ? { parse_mode: options.parseMode } : {}),
    ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
  });
}

export async function editMessageText(
  chatId: number,
  messageId: number,
  text: string,
  options?: {
    replyMarkup?: InlineKeyboardMarkup;
    parseMode?: "HTML" | "MarkdownV2";
  }
): Promise<void> {
  await callTelegram("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    ...(options?.parseMode ? { parse_mode: options.parseMode } : {}),
    ...(options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
  });
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  await callTelegram("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export async function setWebhookUrl(
  url: string,
  secretToken: string
): Promise<TelegramApiResponse<true>> {
  return callTelegram<true>("setWebhook", {
    url,
    secret_token: secretToken,
    allowed_updates: ["message", "callback_query"],
  });
}

export async function getWebhookInfo(): Promise<
  TelegramApiResponse<TelegramWebhookInfo>
> {
  return callTelegram<TelegramWebhookInfo>("getWebhookInfo", {});
}

