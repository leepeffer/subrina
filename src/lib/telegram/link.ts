import { randomBytes } from "node:crypto";
import { getAdminFirestore } from "@/lib/firebase-admin";
import type { TelegramLinkDoc, TelegramLinkCodeDoc } from "./types";

const LINKS_COLLECTION = "telegram_links";
const CODES_COLLECTION = "telegram_link_codes";
const CODE_TTL_MINUTES = 5;
const CODE_LENGTH = 6;

function db() {
  return getAdminFirestore();
}

function nowIso(): string {
  return new Date().toISOString();
}

function generateCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1 to avoid confusion
  const bytes = randomBytes(CODE_LENGTH);
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

// ─── Link code lifecycle ─────────────────────────────────────────────────────

export async function generateLinkCode(
  appUserId: string
): Promise<{ code: string; expiresIn: number }> {
  const code = generateCode();
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + CODE_TTL_MINUTES * 60 * 1000
  );

  const doc: TelegramLinkCodeDoc = {
    code,
    appUserId,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    used: false,
  };

  await db().collection(CODES_COLLECTION).doc(code).set(doc);

  return { code, expiresIn: CODE_TTL_MINUTES * 60 };
}

export async function redeemLinkCode(
  code: string,
  telegramUserId: number,
  telegramUsername?: string
): Promise<"linked" | "invalid" | "expired" | "used"> {
  const firestore = db();
  const normalizedCode = code.toUpperCase();
  const codeRef = firestore.collection(CODES_COLLECTION).doc(normalizedCode);
  const linkRef = firestore.collection(LINKS_COLLECTION).doc(String(telegramUserId));

  return firestore.runTransaction(async (tx) => {
    const codeSnap = await tx.get(codeRef);
    if (!codeSnap.exists) return "invalid";

    const codeData = codeSnap.data() as TelegramLinkCodeDoc;
    if (codeData.used) return "used";

    const expiresAt = new Date(codeData.expiresAt).getTime();
    if (Number.isNaN(expiresAt) || Date.now() >= expiresAt) return "expired";

    const existingLinksQuery = firestore
      .collection(LINKS_COLLECTION)
      .where("appUserId", "==", codeData.appUserId);
    const existingLinksSnap = await tx.get(existingLinksQuery);
    existingLinksSnap.docs.forEach((doc) => {
      if (doc.id !== String(telegramUserId)) {
        tx.delete(doc.ref);
      }
    });

    tx.update(codeRef, { used: true });

    const linkDoc: TelegramLinkDoc = {
      telegramUserId,
      telegramUsername,
      appUserId: codeData.appUserId,
      linkedAt: nowIso(),
    };
    tx.set(linkRef, linkDoc);

    return "linked";
  });
}

// ─── Link queries ────────────────────────────────────────────────────────────

export async function getAppUserForTelegram(
  telegramUserId: number
): Promise<string | null> {
  const doc = await db()
    .collection(LINKS_COLLECTION)
    .doc(String(telegramUserId))
    .get();

  if (!doc.exists) return null;
  const data = doc.data() as TelegramLinkDoc;
  return data.appUserId;
}

export async function getLinkStatusForUser(
  appUserId: string
): Promise<{
  linked: boolean;
  telegramUsername?: string;
  linkedAt?: string;
}> {
  const snap = await db()
    .collection(LINKS_COLLECTION)
    .where("appUserId", "==", appUserId)
    .limit(1)
    .get();

  if (snap.empty) return { linked: false };

  const data = snap.docs[0].data() as TelegramLinkDoc;
  return {
    linked: true,
    telegramUsername: data.telegramUsername,
    linkedAt: data.linkedAt,
  };
}

export async function unlinkTelegram(appUserId: string): Promise<boolean> {
  const snap = await db()
    .collection(LINKS_COLLECTION)
    .where("appUserId", "==", appUserId)
    .limit(1)
    .get();

  if (snap.empty) return false;

  await snap.docs[0].ref.delete();
  return true;
}
