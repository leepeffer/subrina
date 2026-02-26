import { getSchoolTimeZone, todayInSchoolTimezone } from "@/lib/dates";
import type { SemesterConfig } from "@/types";
import type { TelegramIntentReasoningLevel } from "@/lib/ai/telegram-intent-config";
import { getTelegramIntentAIConfig } from "@/lib/ai/telegram-intent-config";
import { normalizeTelegramIntent } from "./intent-normalizer";
import {
  buildTelegramAgentIntentPrompt,
  buildTelegramGeneralQnAPrompt,
  TELEGRAM_AGENT_SYSTEM_MESSAGE,
} from "./intent-prompt";
import { parseTelegramIntentJson } from "./intent-schema";
import type { ParsedAbsenceIntentV2, ParsedTelegramIntent } from "./types";

type JSONValue = Record<string, unknown> | string;
type TelegramProvider = "openrouter" | "openai" | "anthropic";

function cleanJsonResponse(text: string): string {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match ? match[1].trim() : text.trim();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Telegram intent AI timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

function resolveModel(provider: TelegramProvider, configuredModel?: string): string {
  if (configuredModel?.trim()) return configuredModel.trim();
  if (provider === "openrouter") return "x-ai/grok-4.1-fast";
  if (provider === "anthropic") return "claude-sonnet-4-20250514";
  return "gpt-4o";
}

function toReasoningEffort(
  level: TelegramIntentReasoningLevel
): "low" | "medium" | "high" | undefined {
  if (level === "off") return undefined;
  return level;
}

function toOpenRouterReasoningExtraBody(
  level: TelegramIntentReasoningLevel
): Record<string, unknown> | undefined {
  const effort = toReasoningEffort(level);
  if (!effort) return undefined;
  return { reasoning: { effort } };
}

async function callOpenAIJson(
  apiKey: string,
  model: string,
  systemMessage: string,
  prompt: string,
  reasoningLevel: TelegramIntentReasoningLevel
): Promise<JSONValue> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey });
  const reasoningEffort = toReasoningEffort(reasoningLevel);

  const response = await client.chat.completions.create({
    model,
    temperature: 0,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemMessage },
      { role: "user", content: prompt },
    ],
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("No response content from OpenAI");
  return content;
}

async function callOpenRouterJson(
  apiKey: string,
  model: string,
  systemMessage: string,
  prompt: string,
  reasoningLevel: TelegramIntentReasoningLevel
): Promise<JSONValue> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
      "X-Title": "Sub-Bot Telegram Intent",
    },
  });
  const extraBody = toOpenRouterReasoningExtraBody(reasoningLevel);
  const request: Record<string, unknown> = {
    model,
    temperature: 0,
    messages: [
      { role: "system", content: systemMessage },
      { role: "user", content: prompt },
    ],
  };
  if (extraBody) {
    request.extra_body = extraBody;
  }

  const response = await client.chat.completions.create(request as never);

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("No response content from OpenRouter");
  return content;
}

async function callAnthropicJson(
  apiKey: string,
  model: string,
  systemMessage: string,
  prompt: string,
  reasoningLevel: TelegramIntentReasoningLevel
): Promise<JSONValue> {
  void reasoningLevel;
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model,
    max_tokens: 2048,
    temperature: 0,
    system: systemMessage,
    messages: [{ role: "user", content: prompt }],
  });

  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") {
    throw new Error("No text response from Anthropic");
  }
  return textBlock.text;
}

function parseProviderJson(raw: JSONValue): unknown {
  if (typeof raw !== "string") return raw;
  return JSON.parse(cleanJsonResponse(raw));
}

async function callProviderJson(options: {
  provider: TelegramProvider;
  apiKey: string;
  model: string;
  systemMessage: string;
  prompt: string;
  reasoningLevel: TelegramIntentReasoningLevel;
}): Promise<JSONValue> {
  if (options.provider === "openrouter") {
    return callOpenRouterJson(
      options.apiKey,
      options.model,
      options.systemMessage,
      options.prompt,
      options.reasoningLevel
    );
  }
  if (options.provider === "anthropic") {
    return callAnthropicJson(
      options.apiKey,
      options.model,
      options.systemMessage,
      options.prompt,
      options.reasoningLevel
    );
  }
  return callOpenAIJson(
    options.apiKey,
    options.model,
    options.systemMessage,
    options.prompt,
    options.reasoningLevel
  );
}

async function callOpenAIText(
  apiKey: string,
  model: string,
  systemMessage: string,
  prompt: string,
  reasoningLevel: TelegramIntentReasoningLevel
): Promise<string> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({ apiKey });
  const reasoningEffort = toReasoningEffort(reasoningLevel);
  const response = await client.chat.completions.create({
    model,
    temperature: 0.2,
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    messages: [
      { role: "system", content: systemMessage },
      { role: "user", content: prompt },
    ],
  });
  return response.choices[0]?.message?.content?.trim() ?? "";
}

async function callOpenRouterText(
  apiKey: string,
  model: string,
  systemMessage: string,
  prompt: string,
  reasoningLevel: TelegramIntentReasoningLevel
): Promise<string> {
  const { default: OpenAI } = await import("openai");
  const client = new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
      "X-Title": "Sub-Bot Telegram QnA",
    },
  });
  const extraBody = toOpenRouterReasoningExtraBody(reasoningLevel);
  const request: Record<string, unknown> = {
    model,
    temperature: 0.2,
    messages: [
      { role: "system", content: systemMessage },
      { role: "user", content: prompt },
    ],
  };
  if (extraBody) {
    request.extra_body = extraBody;
  }

  const response = await client.chat.completions.create(request as never);
  return response.choices[0]?.message?.content?.trim() ?? "";
}

async function callAnthropicText(
  apiKey: string,
  model: string,
  systemMessage: string,
  prompt: string,
  reasoningLevel: TelegramIntentReasoningLevel
): Promise<string> {
  void reasoningLevel;
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey });
  const response = await client.messages.create({
    model,
    max_tokens: 768,
    temperature: 0.2,
    system: systemMessage,
    messages: [{ role: "user", content: prompt }],
  });
  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock || textBlock.type !== "text") return "";
  return textBlock.text.trim();
}

async function callProviderText(options: {
  provider: TelegramProvider;
  apiKey: string;
  model: string;
  systemMessage: string;
  prompt: string;
  reasoningLevel: TelegramIntentReasoningLevel;
}): Promise<string> {
  if (options.provider === "openrouter") {
    return callOpenRouterText(
      options.apiKey,
      options.model,
      options.systemMessage,
      options.prompt,
      options.reasoningLevel
    );
  }
  if (options.provider === "anthropic") {
    return callAnthropicText(
      options.apiKey,
      options.model,
      options.systemMessage,
      options.prompt,
      options.reasoningLevel
    );
  }
  return callOpenAIText(
    options.apiKey,
    options.model,
    options.systemMessage,
    options.prompt,
    options.reasoningLevel
  );
}

export async function parseTelegramIntentWithAI(options: {
  text: string;
  semester: SemesterConfig;
  throwOnError?: boolean;
}): Promise<ParsedTelegramIntent | null> {
  const throwOnError = Boolean(options.throwOnError);
  const config = await getTelegramIntentAIConfig();
  if (!config.enabled || !config.provider) {
    const reason = config.disabledReason ?? "unavailable";
    const error = new Error(`Telegram intent AI unavailable: ${reason}`);
    if (throwOnError) {
      throw error;
    }
    if (config.disabledReason) {
      console.warn(`[Telegram Intent AI] Disabled: ${config.disabledReason}`);
    }
    return null;
  }

  const timezone = getSchoolTimeZone();
  const todayDate = todayInSchoolTimezone();
  const prompt = await buildTelegramAgentIntentPrompt({
    messageText: options.text,
    schoolTimezone: timezone,
    todayDate,
    semester: options.semester,
  });

  const model = resolveModel(config.provider, config.model);

  try {
    const providerResponsePromise = callProviderJson({
      provider: config.provider,
      apiKey: config.apiKey,
      model,
      systemMessage: TELEGRAM_AGENT_SYSTEM_MESSAGE,
      prompt,
      reasoningLevel: config.reasoningLevel,
    });

    const providerResponse = await withTimeout(
      providerResponsePromise,
      config.timeoutMs
    );

    const parsedJson = parseProviderJson(providerResponse);
    const parsed = parseTelegramIntentJson(parsedJson);

    const normalized = normalizeTelegramIntent(parsed, {
      semester: options.semester,
      todayDate,
      maxOccurrences: config.maxOccurrences,
      sourceParser: "ai",
    });

    return normalized;
  } catch (error) {
    console.warn("[Telegram Intent AI] Failed to parse message:", error);
    if (throwOnError) {
      throw error instanceof Error
        ? error
        : new Error(
            `Telegram intent AI parse failed: ${
              typeof error === "string" ? error : "unknown error"
            }`
          );
    }
    return null;
  }
}

export async function parseAbsenceIntentWithAI(options: {
  text: string;
  semester: SemesterConfig;
}): Promise<ParsedAbsenceIntentV2 | null> {
  return parseTelegramIntentWithAI(options);
}

export async function answerTelegramGeneralQnAWithAI(options: {
  question: string;
  maxChars?: number;
}): Promise<string | null> {
  const question = options.question.trim();
  if (!question) return null;

  const config = await getTelegramIntentAIConfig();
  if (!config.enabled || !config.provider) {
    if (config.disabledReason) {
      console.warn(`[Telegram QnA AI] Disabled: ${config.disabledReason}`);
    }
    return null;
  }

  const timezone = getSchoolTimeZone();
  const todayDate = todayInSchoolTimezone();
  const prompt = await buildTelegramGeneralQnAPrompt({
    question,
    schoolTimezone: timezone,
    todayDate,
  });
  const model = resolveModel(config.provider, config.model);

  try {
    const response = await withTimeout(
      callProviderText({
        provider: config.provider,
        apiKey: config.apiKey,
        model,
        systemMessage:
          "You are Sub-Bot assistant. Answer conversational questions clearly and concisely.",
        prompt,
        reasoningLevel: config.reasoningLevel,
      }),
      config.timeoutMs
    );

    const cleaned = cleanJsonResponse(response).trim();
    if (!cleaned) return null;

    const maxChars = options.maxChars ?? 800;
    if (cleaned.length <= maxChars) return cleaned;
    return `${cleaned.slice(0, maxChars - 1)}…`;
  } catch (error) {
    console.warn("[Telegram QnA AI] Failed to answer message:", error);
    return null;
  }
}

export async function streamTelegramGeneralQnAWithAI(options: {
  question: string;
  maxChars?: number;
  onToken?: (token: string) => void;
}): Promise<string | null> {
  const question = options.question.trim();
  if (!question) return null;

  const config = await getTelegramIntentAIConfig();
  if (!config.enabled || !config.provider) {
    if (config.disabledReason) {
      console.warn(`[Telegram QnA AI] Disabled: ${config.disabledReason}`);
    }
    return null;
  }

  const timezone = getSchoolTimeZone();
  const todayDate = todayInSchoolTimezone();
  const prompt = await buildTelegramGeneralQnAPrompt({
    question,
    schoolTimezone: timezone,
    todayDate,
  });
  const model = resolveModel(config.provider, config.model);
  const maxChars = options.maxChars ?? 800;

  if (config.provider === "anthropic") {
    const full = await answerTelegramGeneralQnAWithAI({
      question,
      maxChars,
    });
    if (full && options.onToken) {
      options.onToken(full);
    }
    return full;
  }

  try {
    const { default: OpenAI } = await import("openai");
    const isOpenRouter = config.provider === "openrouter";
    const client = new OpenAI(
      isOpenRouter
        ? {
            apiKey: config.apiKey,
            baseURL: "https://openrouter.ai/api/v1",
            defaultHeaders: {
              "HTTP-Referer":
                process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
              "X-Title": "Sub-Bot Telegram QnA Stream",
            },
          }
        : { apiKey: config.apiKey }
    );

    const request: Record<string, unknown> = {
      model,
      temperature: 0.2,
      stream: true,
      messages: [
        {
          role: "system",
          content:
            "You are Sub-Bot assistant. Answer conversational questions clearly and concisely.",
        },
        { role: "user", content: prompt },
      ],
    };

    const effort = toReasoningEffort(config.reasoningLevel);
    if (isOpenRouter) {
      const extraBody = toOpenRouterReasoningExtraBody(config.reasoningLevel);
      if (extraBody) {
        request.extra_body = extraBody;
      }
    } else if (effort) {
      request.reasoning_effort = effort;
    }

    const streamPromise = client.chat.completions.create(
      request as never
    ) as unknown as Promise<
      AsyncIterable<{
        choices: Array<{ delta: { content?: string | null } }>;
      }>
    >;
    const stream = await withTimeout(streamPromise, config.timeoutMs);

    let full = "";
    for await (const chunk of stream) {
      const token = chunk.choices[0]?.delta?.content ?? "";
      if (!token) continue;
      if (full.length >= maxChars) continue;

      const remaining = maxChars - full.length;
      const slice = token.slice(0, remaining);
      if (!slice) continue;

      full += slice;
      options.onToken?.(slice);
    }

    const cleaned = cleanJsonResponse(full).trim();
    return cleaned || null;
  } catch (error) {
    console.warn("[Telegram QnA AI] Streaming failed:", error);
    return answerTelegramGeneralQnAWithAI({
      question,
      maxChars,
    });
  }
}
