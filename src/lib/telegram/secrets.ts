import { SecretManagerServiceClient } from "@google-cloud/secret-manager";

const DEFAULT_BOT_TOKEN_SECRET_ID = "telegram-bot-token";
const DEFAULT_WEBHOOK_SECRET_SECRET_ID = "telegram-webhook-secret";
const CACHE_TTL_MS = 5 * 60 * 1000;

export interface TelegramSecrets {
  botToken: string;
  webhookSecret: string;
}

interface CacheEntry {
  value: TelegramSecrets;
  expiresAt: number;
}

let cache: CacheEntry | null = null;
let inFlight: Promise<TelegramSecrets> | null = null;
let secretClient: SecretManagerServiceClient | null = null;

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function getSecretClient(): SecretManagerServiceClient {
  if (!secretClient) {
    secretClient = new SecretManagerServiceClient();
  }
  return secretClient;
}

function getProjectId(): string {
  const projectId =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID;

  if (!projectId) {
    throw new Error(
      "Missing project id for Secret Manager. Set GCLOUD_PROJECT, GOOGLE_CLOUD_PROJECT, or FIREBASE_PROJECT_ID."
    );
  }

  return projectId;
}

function getSecretName(secretId: string): string {
  return `projects/${getProjectId()}/secrets/${secretId}/versions/latest`;
}

function classifySecretError(secretId: string, error: unknown): never {
  const e = error as { code?: number | string; message?: string };
  const code = e.code;
  const details = e.message ? ` (${e.message})` : "";

  if (code === 5 || code === "NOT_FOUND") {
    throw new Error(
      `Secret Manager secret "${secretId}" was not found.${details}`
    );
  }

  if (code === 7 || code === "PERMISSION_DENIED") {
    throw new Error(
      `Permission denied reading Secret Manager secret "${secretId}". Grant Secret Manager Secret Accessor to the runtime service account.${details}`
    );
  }

  throw new Error(
    `Failed to read Secret Manager secret "${secretId}".${details}`
  );
}

async function readSecret(secretId: string): Promise<string> {
  try {
    const [version] = await getSecretClient().accessSecretVersion({
      name: getSecretName(secretId),
    });

    const value = version.payload?.data?.toString("utf8").trim();
    if (!value) {
      throw new Error(`Secret "${secretId}" is empty`);
    }

    return value;
  } catch (error) {
    classifySecretError(secretId, error);
  }
}

function getSecretsFromLocalEnv(): TelegramSecrets {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();

  if (!botToken || !webhookSecret) {
    throw new Error(
      "Missing TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET in local env."
    );
  }

  return { botToken, webhookSecret };
}

async function loadSecrets(): Promise<TelegramSecrets> {
  if (!isProduction()) {
    return getSecretsFromLocalEnv();
  }

  const botTokenSecretId =
    process.env.TELEGRAM_BOT_TOKEN_SECRET_ID?.trim() ||
    DEFAULT_BOT_TOKEN_SECRET_ID;
  const webhookSecretSecretId =
    process.env.TELEGRAM_WEBHOOK_SECRET_ID?.trim() ||
    DEFAULT_WEBHOOK_SECRET_SECRET_ID;

  const [botToken, webhookSecret] = await Promise.all([
    readSecret(botTokenSecretId),
    readSecret(webhookSecretSecretId),
  ]);

  return { botToken, webhookSecret };
}

export async function getTelegramSecrets(): Promise<TelegramSecrets> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) {
    return cache.value;
  }

  if (inFlight) {
    return inFlight;
  }

  inFlight = loadSecrets()
    .then((value) => {
      cache = { value, expiresAt: Date.now() + CACHE_TTL_MS };
      return value;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

