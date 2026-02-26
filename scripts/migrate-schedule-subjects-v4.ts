/**
 * One-time schedule subject backfill migration (v4).
 *
 * - For each teacher schedule entry missing subject, infer once from className.
 * - Do not overwrite existing subject values.
 *
 * Usage:
 *   npm run migrate:schedule-subjects-v4
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { Teacher } from "../src/types";
import { inferSubjectFromClassName } from "../src/lib/schedule";

interface LegacyTeacher extends Partial<Teacher> {
  id: string;
}

async function initFirestore() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
    return;
  }
  if (projectId) {
    initializeApp({ credential: applicationDefault(), projectId });
    return;
  }
  throw new Error("FIREBASE_PROJECT_ID is required in .env.local");
}

async function main() {
  await initFirestore();
  const db = getFirestore();

  const snap = await db.collection("teachers").get();
  if (snap.empty) {
    console.log("No teachers found. Nothing to migrate.");
    return;
  }

  const batch = db.batch();
  let teachersUpdated = 0;
  let scheduleRowsBackfilled = 0;

  for (const doc of snap.docs) {
    const teacher = doc.data() as LegacyTeacher;
    const schedule = Array.isArray(teacher.schedule) ? teacher.schedule : [];
    let touched = false;

    const nextSchedule = schedule.map((entry) => {
      const currentSubject = typeof entry.subject === "string" ? entry.subject.trim() : "";
      if (currentSubject) return entry;

      const inferred = inferSubjectFromClassName(entry.className ?? "");
      if (!inferred) return entry;

      touched = true;
      scheduleRowsBackfilled += 1;
      return {
        ...entry,
        subject: inferred,
      };
    });

    if (!touched) continue;

    batch.set(
      doc.ref,
      {
        ...teacher,
        schedule: nextSchedule,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    teachersUpdated += 1;
  }

  if (teachersUpdated === 0) {
    console.log("No missing schedule subjects found.");
    return;
  }

  await batch.commit();
  console.log(
    `Updated ${teachersUpdated} teacher(s); backfilled ${scheduleRowsBackfilled} schedule subject value(s).`
  );
}

main().catch((error) => {
  console.error("Schedule subject v4 migration failed:", error);
  process.exit(1);
});
