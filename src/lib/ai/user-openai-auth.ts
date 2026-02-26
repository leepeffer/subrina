import { getAdminFirestore } from "@/lib/firebase-admin";
import { getOpenAIOAuthConfig } from "./openai-oauth-config";

const USER_AI_CREDENTIALS_COLLECTION = "user_ai_credentials";
const TOKEN_REFRESH_BUFFER_SECONDS = 60;

export type UserOpenAICredentialMode = "api_key" | "oauth";

interface StoredOpenAICredentials {
  mode: UserOpenAICredentialMode;
  apiKey?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresAt?: string | null;
  scope?: string | null;
  connectedAt?: string | null;
  updatedAt?: string | null;
}

interface UserAICredentialsDoc {
  userId: string;
  openai?: StoredOpenAICredentials;
  updatedAt?: string;
}

export interface UserOpenAICredentialStatus {
  connected: boolean;
  mode: UserOpenAICredentialMode | null;
  hasApiKey: boolean;
  hasRefreshToken: boolean;
  expiresAt: string | null;
  connectedAt: string | null;
  updatedAt: string | null;
}

interface OpenAITokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  scope?: string;
}

function credentialsDoc(userId: string) {
  return getAdminFirestore()
    .collection(USER_AI_CREDENTIALS_COLLECTION)
    .doc(userId);
}

function parseStoredOpenAICredentials(
  input: unknown
): StoredOpenAICredentials | null {
  if (!input || typeof input !== "object") return null;

  const candidate = input as Partial<StoredOpenAICredentials>;
  if (candidate.mode !== "api_key" && candidate.mode !== "oauth") return null;

  return {
    mode: candidate.mode,
    apiKey: typeof candidate.apiKey === "string" ? candidate.apiKey : undefined,
    accessToken:
      typeof candidate.accessToken === "string"
        ? candidate.accessToken
        : undefined,
    refreshToken:
      typeof candidate.refreshToken === "string"
        ? candidate.refreshToken
        : undefined,
    expiresAt:
      typeof candidate.expiresAt === "string" || candidate.expiresAt === null
        ? candidate.expiresAt
        : undefined,
    scope: typeof candidate.scope === "string" ? candidate.scope : undefined,
    connectedAt:
      typeof candidate.connectedAt === "string" ? candidate.connectedAt : undefined,
    updatedAt:
      typeof candidate.updatedAt === "string" ? candidate.updatedAt : undefined,
  };
}

async function getStoredCredentials(
  userId: string
): Promise<StoredOpenAICredentials | null> {
  const snap = await credentialsDoc(userId).get();
  if (!snap.exists) return null;

  const data = snap.data() as UserAICredentialsDoc;
  return parseStoredOpenAICredentials(data.openai);
}

function getExpiryIso(expiresInSeconds?: number): string | null {
  if (!expiresInSeconds || Number.isNaN(expiresInSeconds)) return null;
  return new Date(Date.now() + expiresInSeconds * 1000).toISOString();
}

function isTokenStillUsable(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const expiresAtMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresAtMs)) return false;
  return expiresAtMs - Date.now() > TOKEN_REFRESH_BUFFER_SECONDS * 1000;
}

function getErrorMessage(status: number, body: unknown): string {
  const suffix =
    body && typeof body === "object" && "error_description" in body
      ? String((body as { error_description: unknown }).error_description)
      : body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : "Unknown OAuth error";

  return `OpenAI OAuth token request failed (${status}): ${suffix}`;
}

async function requestOpenAIToken(
  params: URLSearchParams,
  options?: {
    includeRedirectUri?: boolean;
  }
): Promise<OpenAITokenResponse> {
  const config = getOpenAIOAuthConfig();

  params.set("client_id", config.clientId);
  if (config.clientSecret) {
    params.set("client_secret", config.clientSecret);
  }
  if (options?.includeRedirectUri) {
    params.set("redirect_uri", config.redirectUri);
  }

  const response = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  if (!response.ok) {
    throw new Error(getErrorMessage(response.status, body));
  }

  const accessToken =
    typeof body.access_token === "string" ? body.access_token : "";
  if (!accessToken) {
    throw new Error("OpenAI OAuth token response did not include access_token.");
  }

  return {
    accessToken,
    refreshToken:
      typeof body.refresh_token === "string" ? body.refresh_token : undefined,
    expiresIn:
      typeof body.expires_in === "number" ? body.expires_in : undefined,
    scope: typeof body.scope === "string" ? body.scope : undefined,
  };
}

export async function exchangeOpenAIOAuthCode(
  code: string
): Promise<OpenAITokenResponse> {
  const params = new URLSearchParams();
  params.set("grant_type", "authorization_code");
  params.set("code", code);
  return requestOpenAIToken(params, { includeRedirectUri: true });
}

async function refreshOpenAIOAuthAccessToken(
  refreshToken: string
): Promise<OpenAITokenResponse> {
  const params = new URLSearchParams();
  params.set("grant_type", "refresh_token");
  params.set("refresh_token", refreshToken);
  return requestOpenAIToken(params);
}

export async function setUserOpenAIAPIKey(
  userId: string,
  apiKey: string
): Promise<void> {
  const now = new Date().toISOString();
  await credentialsDoc(userId).set(
    {
      userId,
      openai: {
        mode: "api_key",
        apiKey,
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
        scope: null,
        connectedAt: now,
        updatedAt: now,
      },
      updatedAt: now,
    },
    { merge: true }
  );
}

export async function setUserOpenAIOAuthTokens(
  userId: string,
  tokens: OpenAITokenResponse
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await getStoredCredentials(userId);
  await credentialsDoc(userId).set(
    {
      userId,
      openai: {
        mode: "oauth",
        apiKey: null,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken ?? existing?.refreshToken,
        expiresAt: getExpiryIso(tokens.expiresIn),
        scope: tokens.scope ?? existing?.scope,
        connectedAt: existing?.connectedAt ?? now,
        updatedAt: now,
      },
      updatedAt: now,
    },
    { merge: true }
  );
}

export async function deleteUserOpenAICredentials(userId: string): Promise<void> {
  const now = new Date().toISOString();
  await credentialsDoc(userId).set(
    {
      userId,
      openai: null,
      updatedAt: now,
    },
    { merge: true }
  );
}

export async function getUserOpenAICredentialStatus(
  userId: string
): Promise<UserOpenAICredentialStatus> {
  const creds = await getStoredCredentials(userId);

  if (!creds) {
    return {
      connected: false,
      mode: null,
      hasApiKey: false,
      hasRefreshToken: false,
      expiresAt: null,
      connectedAt: null,
      updatedAt: null,
    };
  }

  return {
    connected:
      creds.mode === "api_key"
        ? Boolean(creds.apiKey)
        : Boolean(creds.accessToken || creds.refreshToken),
    mode: creds.mode,
    hasApiKey: Boolean(creds.apiKey),
    hasRefreshToken: Boolean(creds.refreshToken),
    expiresAt: creds.expiresAt ?? null,
    connectedAt: creds.connectedAt ?? null,
    updatedAt: creds.updatedAt ?? null,
  };
}

export async function getUserOpenAIAccessToken(
  userId: string
): Promise<string | null> {
  const creds = await getStoredCredentials(userId);
  if (!creds) return null;

  if (creds.mode === "api_key") {
    return creds.apiKey ?? null;
  }

  if (creds.mode !== "oauth") return null;

  if (creds.accessToken && isTokenStillUsable(creds.expiresAt)) {
    return creds.accessToken;
  }

  if (!creds.refreshToken) {
    return creds.accessToken ?? null;
  }

  const refreshed = await refreshOpenAIOAuthAccessToken(creds.refreshToken);
  await setUserOpenAIOAuthTokens(userId, refreshed);
  return refreshed.accessToken;
}
