import { getAdminFirestore } from "@/lib/firebase-admin";

export interface SubrinaChatSettings {
  enabled: boolean;
  retentionDays: number;
  streamingMode: "hybrid";
  updatedAt?: string;
  updatedBy?: string;
}

const SETTINGS_COLLECTION = "app_settings";
const SETTINGS_DOC_ID = "subrina_chat";
const SETTINGS_CACHE_TTL_MS = 30_000;

let cachedSettings:
  | {
      expiresAt: number;
      value: SubrinaChatSettings;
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

function getEnvDefaults(): SubrinaChatSettings {
  const retentionParsed = parseNumber(process.env.SUBRINA_CHAT_RETENTION_DAYS);
  return {
    enabled: parseBoolEnv(process.env.SUBRINA_WEB_CHAT_ENABLED, false),
    retentionDays:
      retentionParsed === null ? 30 : clamp(Math.round(retentionParsed), 7, 90),
    streamingMode: "hybrid",
  };
}

function sanitizeStoredSettings(
  value: unknown
): Partial<SubrinaChatSettings> {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const result: Partial<SubrinaChatSettings> = {};

  if (typeof raw.enabled === "boolean") {
    result.enabled = raw.enabled;
  }

  const retentionDays = parseNumber(raw.retentionDays);
  if (retentionDays !== null) {
    result.retentionDays = clamp(Math.round(retentionDays), 7, 90);
  }

  // v1 fixed mode
  result.streamingMode = "hybrid";

  if (typeof raw.updatedAt === "string") {
    result.updatedAt = raw.updatedAt;
  }
  if (typeof raw.updatedBy === "string") {
    result.updatedBy = raw.updatedBy;
  }

  return result;
}

async function readStoredSettings(): Promise<Partial<SubrinaChatSettings>> {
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
    ...getEnvDefaults(),
    ...stored,
  };

  cachedSettings = {
    expiresAt: now + SETTINGS_CACHE_TTL_MS,
    value: merged,
  };

  return stored;
}

export async function getSubrinaChatSettings(): Promise<SubrinaChatSettings> {
  const defaults = getEnvDefaults();
  const stored = await readStoredSettings();
  return {
    ...defaults,
    ...stored,
    streamingMode: "hybrid",
  };
}

export async function saveSubrinaChatSettings(
  input: Partial<SubrinaChatSettings>,
  updatedBy?: string
): Promise<SubrinaChatSettings> {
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
  return getSubrinaChatSettings();
}
