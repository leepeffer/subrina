import { getAdminFirestore } from "@/lib/firebase-admin";
import { getAIConfig } from "./config";

export type TelegramIntentProvider = "openrouter" | "openai" | "anthropic";
export type TelegramIntentReasoningLevel =
  | "off"
  | "low"
  | "medium"
  | "high";

export interface TelegramIntentAIConfig {
  enabled: boolean;
  generalAgentEnabled: boolean;
  disabledReason?: string;
  provider: TelegramIntentProvider | null;
  apiKey: string;
  model?: string;
  reasoningLevel: TelegramIntentReasoningLevel;
  minConfidence: number;
  timeoutMs: number;
  maxOccurrences: number;
}

export interface TelegramIntentAISettings {
  enabled: boolean;
  generalAgentEnabled: boolean;
  provider: TelegramIntentProvider | null;
  model: string;
  reasoningLevel: TelegramIntentReasoningLevel;
  minConfidence: number;
  timeoutMs: number;
  maxOccurrences: number;
  updatedAt?: string;
  updatedBy?: string;
}

const VALID_PROVIDERS = new Set<TelegramIntentProvider>([
  "openrouter",
  "openai",
  "anthropic",
]);
const VALID_REASONING_LEVELS = new Set<TelegramIntentReasoningLevel>([
  "off",
  "low",
  "medium",
  "high",
]);

const SETTINGS_COLLECTION = "app_settings";
const SETTINGS_DOC_ID = "telegram_intent_ai";
const SETTINGS_CACHE_TTL_MS = 30_000;

let cachedSettings:
  | {
      expiresAt: number;
      value: TelegramIntentAISettings;
    }
  | undefined;

function parseBoolEnv(value: string | undefined, fallback: boolean): boolean {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseNumberEnv(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = parseNumber(value);
  if (parsed === null) return fallback;
  return clamp(parsed, min, max);
}

function normalizeProvider(value: unknown): TelegramIntentProvider | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase() as TelegramIntentProvider;
  return VALID_PROVIDERS.has(normalized) ? normalized : null;
}

function normalizeReasoningLevel(
  value: unknown
): TelegramIntentReasoningLevel | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase() as TelegramIntentReasoningLevel;
  return VALID_REASONING_LEVELS.has(normalized) ? normalized : null;
}

function resolveEnvProvider(): TelegramIntentProvider | null {
  const telegramProvider = normalizeProvider(process.env.TELEGRAM_INTENT_AI_PROVIDER);
  if (telegramProvider) return telegramProvider;

  const aiConfig = getAIConfig();
  return normalizeProvider(aiConfig.provider);
}

function getProviderKey(provider: TelegramIntentProvider): string {
  if (provider === "openrouter") return process.env.OPENROUTER_API_KEY ?? "";
  if (provider === "openai") return process.env.OPENAI_API_KEY ?? "";
  return process.env.ANTHROPIC_API_KEY ?? "";
}

function getEnvSettingsDefaults(): TelegramIntentAISettings {
  const envReasoning =
    normalizeReasoningLevel(process.env.TELEGRAM_INTENT_AI_REASONING_LEVEL) ??
    "off";
  return {
    enabled: parseBoolEnv(process.env.TELEGRAM_INTENT_AI_ENABLED, false),
    generalAgentEnabled: parseBoolEnv(
      process.env.TELEGRAM_GENERAL_AGENT_ENABLED,
      false
    ),
    provider: resolveEnvProvider(),
    model:
      process.env.TELEGRAM_INTENT_AI_MODEL?.trim() ||
      process.env.AI_MODEL?.trim() ||
      "",
    reasoningLevel: envReasoning,
    minConfidence: parseNumberEnv(
      process.env.TELEGRAM_INTENT_AI_MIN_CONFIDENCE,
      0.65,
      0,
      1
    ),
    timeoutMs: parseNumberEnv(
      process.env.TELEGRAM_INTENT_AI_TIMEOUT_MS,
      12000,
      1000,
      60000
    ),
    maxOccurrences: parseNumberEnv(
      process.env.TELEGRAM_INTENT_AI_MAX_OCCURRENCES,
      20,
      1,
      100
    ),
  };
}

function sanitizeStoredSettings(
  value: unknown
): Partial<TelegramIntentAISettings> {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const result: Partial<TelegramIntentAISettings> = {};

  if (typeof raw.enabled === "boolean") {
    result.enabled = raw.enabled;
  }
  if (typeof raw.generalAgentEnabled === "boolean") {
    result.generalAgentEnabled = raw.generalAgentEnabled;
  }

  if (raw.provider === null) {
    result.provider = null;
  } else {
    const provider = normalizeProvider(raw.provider);
    if (provider) result.provider = provider;
  }

  if (typeof raw.model === "string") {
    result.model = raw.model.trim();
  }
  const reasoningLevel = normalizeReasoningLevel(raw.reasoningLevel);
  if (reasoningLevel) {
    result.reasoningLevel = reasoningLevel;
  }

  const minConfidence = parseNumber(raw.minConfidence);
  if (minConfidence !== null) {
    result.minConfidence = clamp(minConfidence, 0, 1);
  }

  const timeoutMs = parseNumber(raw.timeoutMs);
  if (timeoutMs !== null) {
    result.timeoutMs = clamp(timeoutMs, 1000, 60000);
  }

  const maxOccurrences = parseNumber(raw.maxOccurrences);
  if (maxOccurrences !== null) {
    result.maxOccurrences = clamp(maxOccurrences, 1, 100);
  }

  if (typeof raw.updatedAt === "string") {
    result.updatedAt = raw.updatedAt;
  }
  if (typeof raw.updatedBy === "string") {
    result.updatedBy = raw.updatedBy;
  }

  return result;
}

async function readStoredSettings(): Promise<Partial<TelegramIntentAISettings>> {
  const now = Date.now();
  if (cachedSettings && cachedSettings.expiresAt > now) {
    return cachedSettings.value;
  }

  const doc = await getAdminFirestore()
    .collection(SETTINGS_COLLECTION)
    .doc(SETTINGS_DOC_ID)
    .get();

  const stored = sanitizeStoredSettings(doc.exists ? doc.data() : null);
  const merged = {
    ...getEnvSettingsDefaults(),
    ...stored,
  };

  cachedSettings = {
    expiresAt: now + SETTINGS_CACHE_TTL_MS,
    value: merged,
  };

  return stored;
}

export async function getTelegramIntentAISettings(): Promise<TelegramIntentAISettings> {
  const defaults = getEnvSettingsDefaults();
  const stored = await readStoredSettings();
  return {
    ...defaults,
    ...stored,
  };
}

export async function saveTelegramIntentAISettings(
  input: Partial<TelegramIntentAISettings>,
  updatedBy?: string
): Promise<TelegramIntentAISettings> {
  const sanitized = sanitizeStoredSettings(input);
  const now = new Date().toISOString();

  const payload = {
    ...sanitized,
    updatedAt: now,
    ...(updatedBy ? { updatedBy } : {}),
  };

  await getAdminFirestore()
    .collection(SETTINGS_COLLECTION)
    .doc(SETTINGS_DOC_ID)
    .set(payload, { merge: true });

  cachedSettings = undefined;
  return getTelegramIntentAISettings();
}

export async function getTelegramIntentAIConfig(): Promise<TelegramIntentAIConfig> {
  const settings = await getTelegramIntentAISettings();

  if (!settings.enabled || !settings.provider) {
    const disabledReason = !settings.enabled
      ? "disabled_by_settings"
      : "provider_not_configured";
    return {
      enabled: false,
      generalAgentEnabled: settings.generalAgentEnabled,
      disabledReason,
      provider: null,
      apiKey: "",
      model: settings.model || undefined,
      reasoningLevel: settings.reasoningLevel,
      minConfidence: settings.minConfidence,
      timeoutMs: settings.timeoutMs,
      maxOccurrences: settings.maxOccurrences,
    };
  }

  const apiKey = getProviderKey(settings.provider);
  if (!apiKey) {
    const disabledReason = `missing_${settings.provider}_api_key`;
    return {
      enabled: false,
      generalAgentEnabled: settings.generalAgentEnabled,
      disabledReason,
      provider: null,
      apiKey: "",
      model: settings.model || undefined,
      reasoningLevel: settings.reasoningLevel,
      minConfidence: settings.minConfidence,
      timeoutMs: settings.timeoutMs,
      maxOccurrences: settings.maxOccurrences,
    };
  }

  return {
    enabled: settings.enabled,
    generalAgentEnabled: settings.generalAgentEnabled,
    provider: settings.provider,
    apiKey,
    model: settings.model || undefined,
    reasoningLevel: settings.reasoningLevel,
    minConfidence: settings.minConfidence,
    timeoutMs: settings.timeoutMs,
    maxOccurrences: settings.maxOccurrences,
  };
}
