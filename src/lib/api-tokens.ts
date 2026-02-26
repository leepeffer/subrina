import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { v4 as uuid } from "uuid";
import { getAdminFirestore } from "@/lib/firebase-admin";

const API_TOKENS_COLLECTION = "api_tokens";
const TOKEN_PREFIX = "sbt_live";
const TOKEN_SECRET_BYTES = 24;
const TOKEN_TTL_DAYS = 90;

export type ApiTokenScope = "full_access";
export type ApiTokenStatus = "active" | "revoked";

interface ApiTokenDoc {
  id: string;
  userId: string;
  label: string;
  tokenHash: string;
  scope: ApiTokenScope;
  status: ApiTokenStatus;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface ApiTokenSummary {
  id: string;
  label: string;
  scope: ApiTokenScope;
  status: ApiTokenStatus;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface ApiTokenAuthContext {
  userId: string;
  tokenId: string;
  label: string;
  scope: ApiTokenScope;
}

function tokensCollection() {
  return getAdminFirestore().collection(API_TOKENS_COLLECTION);
}

function tokenDoc(id: string) {
  return tokensCollection().doc(id);
}

function nowIso(): string {
  return new Date().toISOString();
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function hashTokenSecret(tokenId: string, secret: string): string {
  return createHash("sha256").update(`${tokenId}.${secret}`).digest("hex");
}

function parseToken(raw: string): { tokenId: string; secret: string } | null {
  const value = raw.trim();
  const prefix = `${TOKEN_PREFIX}_`;
  if (!value.startsWith(prefix)) return null;

  const body = value.slice(prefix.length);
  const firstUnderscore = body.indexOf("_");
  if (firstUnderscore === -1) return null;

  const tokenId = body.slice(0, firstUnderscore);
  const secret = body.slice(firstUnderscore + 1);

  if (!tokenId || !secret) return null;
  return { tokenId, secret };
}

function toSummary(doc: ApiTokenDoc): ApiTokenSummary {
  return {
    id: doc.id,
    label: doc.label,
    scope: doc.scope,
    status: doc.status,
    createdAt: doc.createdAt,
    expiresAt: doc.expiresAt,
    lastUsedAt: doc.lastUsedAt,
    revokedAt: doc.revokedAt,
  };
}

function isTokenExpired(expiresAt: string): boolean {
  const expiresAtMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresAtMs)) return true;
  return Date.now() >= expiresAtMs;
}

function safeEqualHex(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, "hex");
  const right = Buffer.from(rightHex, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function listUserApiTokens(userId: string): Promise<ApiTokenSummary[]> {
  const snap = await tokensCollection().where("userId", "==", userId).get();
  const records = snap.docs
    .map((doc) => doc.data() as ApiTokenDoc)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return records.map(toSummary);
}

export async function createUserApiToken(
  userId: string,
  label: string
): Promise<{ token: string; summary: ApiTokenSummary }> {
  const tokenId = uuid();
  const secret = randomBytes(TOKEN_SECRET_BYTES).toString("hex");
  const tokenHash = hashTokenSecret(tokenId, secret);
  const createdAt = nowIso();
  const expiresAt = addDaysIso(TOKEN_TTL_DAYS);

  const doc: ApiTokenDoc = {
    id: tokenId,
    userId,
    label,
    tokenHash,
    scope: "full_access",
    status: "active",
    createdAt,
    expiresAt,
    lastUsedAt: null,
    revokedAt: null,
  };

  await tokenDoc(tokenId).set(doc);

  return {
    token: `${TOKEN_PREFIX}_${tokenId}_${secret}`,
    summary: toSummary(doc),
  };
}

export async function authenticateApiToken(
  rawToken: string
): Promise<ApiTokenAuthContext | null> {
  const parsed = parseToken(rawToken);
  if (!parsed) return null;

  const snap = await tokenDoc(parsed.tokenId).get();
  if (!snap.exists) return null;

  const record = snap.data() as ApiTokenDoc;
  if (!record || record.status !== "active") return null;
  if (isTokenExpired(record.expiresAt)) return null;

  const candidateHash = hashTokenSecret(parsed.tokenId, parsed.secret);
  if (!safeEqualHex(candidateHash, record.tokenHash)) return null;

  await tokenDoc(parsed.tokenId).set(
    { lastUsedAt: nowIso() },
    { merge: true }
  );

  return {
    userId: record.userId,
    tokenId: record.id,
    label: record.label,
    scope: record.scope,
  };
}

export async function revokeUserApiToken(
  userId: string,
  tokenId: string
): Promise<"revoked" | "already_revoked" | "not_found" | "forbidden"> {
  const snap = await tokenDoc(tokenId).get();
  if (!snap.exists) return "not_found";

  const record = snap.data() as ApiTokenDoc;
  if (!record || record.userId !== userId) return "forbidden";
  if (record.status === "revoked") return "already_revoked";

  await tokenDoc(tokenId).set(
    {
      status: "revoked",
      revokedAt: nowIso(),
    },
    { merge: true }
  );
  return "revoked";
}
