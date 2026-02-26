/**
 * One-time schedule profile migration (v3).
 *
 * - Adds/normalizes semester.scheduleProfiles and defaultScheduleProfileByTeacherType
 * - Mirrors legacy semester period fields from the secondary profile
 * - Ensures teacherType is populated (legacy fallback)
 *
 * Usage:
 *   npm run migrate:schedule-profiles-v3
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { SemesterConfig, Teacher } from "../src/types";
import { normalizeSemesterConfig } from "../src/lib/bell-schedules";
import { inferTeacherTypeFromLegacyTeacher } from "../src/lib/teacher-types";

interface LegacyTeacher extends Partial<Teacher> {
  id: string;
  isTeacherAssistant?: boolean;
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

async function migrateSemester(db: FirebaseFirestore.Firestore): Promise<void> {
  const ref = db.collection("semester").doc("config");
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    throw new Error("Semester config not found.");
  }

  const raw = snapshot.data() as SemesterConfig;
  const normalized = normalizeSemesterConfig(raw);
  await ref.set(normalized);

  console.log("Semester schedule profiles normalized.");
}

async function migrateTeachers(db: FirebaseFirestore.Firestore): Promise<void> {
  const snap = await db.collection("teachers").get();
  if (snap.empty) {
    console.log("No teachers found. Teacher migration skipped.");
    return;
  }

  const batch = db.batch();
  let updatedCount = 0;

  snap.docs.forEach((doc) => {
    const teacher = doc.data() as LegacyTeacher;
    const migrated: LegacyTeacher = {
      ...teacher,
      teacherType: teacher.teacherType ?? inferTeacherTypeFromLegacyTeacher(teacher),
      updatedAt: new Date().toISOString(),
    };
    batch.set(doc.ref, migrated);
    updatedCount += 1;
  });

  await batch.commit();
  console.log(`Migrated ${updatedCount} teacher record(s).`);
}

async function main() {
  await initFirestore();
  const db = getFirestore();
  await migrateSemester(db);
  await migrateTeachers(db);
}

main().catch((error) => {
  console.error("Schedule profile v3 migration failed:", error);
  process.exit(1);
});
