/**
 * One-time teacher v2 migration.
 *
 * - Adds teacherType (legacy TA -> teacher_assistant, else secondary_teacher)
 * - Adds nickname (empty string when missing)
 * - Resets subjects to [] (cannot-subject semantics)
 *
 * Usage:
 *   npm run migrate:teachers-v2
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { Teacher } from "../src/types";
import { inferTeacherTypeFromLegacyTeacher } from "../src/lib/teacher-types";

interface LegacyTeacher extends Partial<Teacher> {
  id: string;
  isTeacherAssistant?: boolean;
}

async function main() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  } else if (projectId) {
    initializeApp({ credential: applicationDefault(), projectId });
  } else {
    throw new Error("FIREBASE_PROJECT_ID is required in .env.local");
  }

  const db = getFirestore();
  const snapshot = await db.collection("teachers").get();

  if (snapshot.empty) {
    console.log("No teachers found. Nothing to migrate.");
    return;
  }

  const batch = db.batch();
  let updatedCount = 0;

  for (const doc of snapshot.docs) {
    const teacher = doc.data() as LegacyTeacher;
    const migrated: LegacyTeacher = {
      ...teacher,
      nickname: typeof teacher.nickname === "string" ? teacher.nickname : "",
      teacherType: teacher.teacherType ?? inferTeacherTypeFromLegacyTeacher(teacher),
      subjects: [],
      updatedAt: new Date().toISOString(),
    };

    batch.set(doc.ref, migrated);
    updatedCount += 1;
  }

  await batch.commit();
  console.log(`Migrated ${updatedCount} teacher record(s) to teacher v2.`);
}

main().catch((error) => {
  console.error("Teacher v2 migration failed:", error);
  process.exit(1);
});
