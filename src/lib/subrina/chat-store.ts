import { getAdminFirestore } from "@/lib/firebase-admin";
import type {
  ChatMessage,
  ChatThreadState,
  PendingAction,
} from "./chat-types";

const THREADS_COLLECTION = "subrina_chat_threads";
const MESSAGES_SUBCOLLECTION = "messages";
const MAX_MESSAGES_RETURNED = 200;

interface ChatThreadDoc {
  userId: string;
  status: "active";
  pendingAction: PendingAction | null;
  updatedAt: string;
  expiresAt: string;
}

function db() {
  return getAdminFirestore();
}

function nowIso(): string {
  return new Date().toISOString();
}

function expiresAtIso(retentionDays: number): string {
  const now = Date.now();
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000;
  return new Date(now + retentionMs).toISOString();
}

function cutoffIso(retentionDays: number): string {
  const now = Date.now();
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000;
  return new Date(now - retentionMs).toISOString();
}

function normalizeThreadDoc(
  userId: string,
  raw: Partial<ChatThreadDoc> | undefined,
  retentionDays: number
): ChatThreadState {
  const now = nowIso();
  return {
    userId,
    status: "active",
    pendingAction: raw?.pendingAction ?? null,
    updatedAt: raw?.updatedAt ?? now,
    expiresAt: raw?.expiresAt ?? expiresAtIso(retentionDays),
  };
}

async function deleteMessageDocs(userId: string): Promise<void> {
  const ref = db().collection(THREADS_COLLECTION).doc(userId);
  const messagesSnap = await ref.collection(MESSAGES_SUBCOLLECTION).get();
  if (messagesSnap.empty) return;

  const batchSize = 400;
  for (let i = 0; i < messagesSnap.docs.length; i += batchSize) {
    const chunk = messagesSnap.docs.slice(i, i + batchSize);
    const batch = db().batch();
    for (const doc of chunk) {
      batch.delete(doc.ref);
    }
    await batch.commit();
  }
}

async function pruneMessagesBeforeCutoff(
  userId: string,
  retentionDays: number
): Promise<void> {
  const threadRef = db().collection(THREADS_COLLECTION).doc(userId);
  const cutoff = cutoffIso(retentionDays);
  const oldMessages = await threadRef
    .collection(MESSAGES_SUBCOLLECTION)
    .where("createdAt", "<", cutoff)
    .get();

  if (oldMessages.empty) return;

  const batchSize = 400;
  for (let i = 0; i < oldMessages.docs.length; i += batchSize) {
    const chunk = oldMessages.docs.slice(i, i + batchSize);
    const batch = db().batch();
    chunk.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
}

export async function clearSubrinaChatThread(userId: string): Promise<void> {
  await deleteMessageDocs(userId);
  await db().collection(THREADS_COLLECTION).doc(userId).delete();
}

export async function getSubrinaChatThreadState(
  userId: string,
  retentionDays: number
): Promise<{ thread: ChatThreadState; messages: ChatMessage[] }> {
  const threadRef = db().collection(THREADS_COLLECTION).doc(userId);
  const snap = await threadRef.get();

  let thread = normalizeThreadDoc(
    userId,
    snap.exists ? (snap.data() as Partial<ChatThreadDoc>) : undefined,
    retentionDays
  );

  if (!snap.exists) {
    await threadRef.set(thread);
  } else {
    const expiredAtMs = Date.parse(thread.expiresAt);
    if (Number.isFinite(expiredAtMs) && Date.now() > expiredAtMs) {
      await clearSubrinaChatThread(userId);
      thread = normalizeThreadDoc(userId, undefined, retentionDays);
      await threadRef.set(thread);
    }
  }

  await pruneMessagesBeforeCutoff(userId, retentionDays);

  const messagesSnap = await threadRef
    .collection(MESSAGES_SUBCOLLECTION)
    .orderBy("createdAt", "asc")
    .limit(MAX_MESSAGES_RETURNED)
    .get();

  const messages = messagesSnap.docs.map((doc) => doc.data() as ChatMessage);

  const refreshed: ChatThreadState = {
    ...thread,
    updatedAt: nowIso(),
    expiresAt: expiresAtIso(retentionDays),
  };
  await threadRef.set(refreshed, { merge: true });

  return { thread: refreshed, messages };
}

export async function appendSubrinaChatMessages(params: {
  userId: string;
  retentionDays: number;
  messages: ChatMessage[];
  pendingAction: PendingAction | null;
}): Promise<ChatThreadState> {
  const threadRef = db().collection(THREADS_COLLECTION).doc(params.userId);
  const state: ChatThreadState = {
    userId: params.userId,
    status: "active",
    pendingAction: params.pendingAction,
    updatedAt: nowIso(),
    expiresAt: expiresAtIso(params.retentionDays),
  };

  const batch = db().batch();
  batch.set(threadRef, state, { merge: true });
  for (const message of params.messages) {
    const messageRef = threadRef
      .collection(MESSAGES_SUBCOLLECTION)
      .doc(message.id);
    batch.set(messageRef, message);
  }
  await batch.commit();

  return state;
}

export async function setSubrinaPendingAction(params: {
  userId: string;
  retentionDays: number;
  pendingAction: PendingAction | null;
}): Promise<ChatThreadState> {
  const threadRef = db().collection(THREADS_COLLECTION).doc(params.userId);
  const state: ChatThreadState = {
    userId: params.userId,
    status: "active",
    pendingAction: params.pendingAction,
    updatedAt: nowIso(),
    expiresAt: expiresAtIso(params.retentionDays),
  };

  await threadRef.set(state, { merge: true });
  return state;
}
