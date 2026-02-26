import { getAdminFirestore } from "@/lib/firebase-admin";
import type { ConversationState } from "./types";

const COLLECTION = "telegram_conversations";
const CONVERSATION_TTL_MS = 15 * 60 * 1000; // 15 minutes

interface ConversationDoc {
  chatId: number;
  userId: string;
  state: ConversationState;
  updatedAt: string;
  expiresAt: string;
}

function db() {
  return getAdminFirestore();
}

function nowIso(): string {
  return new Date().toISOString();
}

function expiryIso(from: number): string {
  return new Date(from + CONVERSATION_TTL_MS).toISOString();
}

export async function getConversation(
  chatId: number
): Promise<ConversationState | undefined> {
  const ref = db().collection(COLLECTION).doc(String(chatId));
  const snap = await ref.get();
  if (!snap.exists) return undefined;

  const data = snap.data() as ConversationDoc;
  const expiresAtMs = Date.parse(data.expiresAt);
  if (Number.isNaN(expiresAtMs) || Date.now() >= expiresAtMs) {
    await ref.delete();
    return undefined;
  }

  return data.state;
}

export async function setConversation(state: ConversationState): Promise<void> {
  const now = Date.now();
  const doc: ConversationDoc = {
    chatId: state.chatId,
    userId: state.userId,
    state,
    updatedAt: nowIso(),
    expiresAt: expiryIso(now),
  };

  await db().collection(COLLECTION).doc(String(state.chatId)).set(doc);
}

export async function clearConversation(chatId: number): Promise<void> {
  await db().collection(COLLECTION).doc(String(chatId)).delete();
}

export async function createConversation(
  chatId: number,
  userId: string
): Promise<ConversationState> {
  const state: ConversationState = {
    step: "idle",
    chatId,
    userId,
    createdAt: Date.now(),
  };

  await setConversation(state);
  return state;
}

