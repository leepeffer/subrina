import { getAdminFirestore } from "@/lib/firebase-admin";

const COLLECTION = "telegram_processed_updates";
const TTL_MS = 24 * 60 * 60 * 1000;

interface ProcessedUpdateDoc {
  updateId: number;
  processedAt: string;
  expiresAt: string;
}

function db() {
  return getAdminFirestore();
}

function nowIso(): string {
  return new Date().toISOString();
}

export async function markUpdateProcessed(
  updateId: number
): Promise<"new" | "duplicate"> {
  const ref = db().collection(COLLECTION).doc(String(updateId));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TTL_MS);
  const doc: ProcessedUpdateDoc = {
    updateId,
    processedAt: nowIso(),
    expiresAt: expiresAt.toISOString(),
  };

  try {
    await ref.create(doc);
    return "new";
  } catch (error) {
    const e = error as { code?: number | string; message?: string };
    const message = (e.message || "").toLowerCase();
    if (
      e.code === 6 ||
      e.code === "ALREADY_EXISTS" ||
      message.includes("already_exists") ||
      message.includes("already exists")
    ) {
      return "duplicate";
    }
    throw error;
  }
}
