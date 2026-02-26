/**
 * Seed Firestore with data from local JSON files.
 * Usage: npm run seed
 *
 * Requires FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
 * in .env.local (or Application Default Credentials).
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

const DATA_DIR = join(process.cwd(), "data");
const DEFAULT_SUBJECTS = [
  "Mathematics",
  "English",
  "Science",
  "History",
  "Geography",
  "Physics",
  "Chemistry",
  "Biology",
  "Art",
  "Music",
  "Physical Education",
  "Computer Science",
  "Foreign Language",
  "Social Studies",
  "Portugues",
];

function readJSON<T>(filename: string): T {
  const fp = join(DATA_DIR, filename);
  if (!existsSync(fp)) {
    console.log(`  Skipping ${filename} (file not found)`);
    return (Array.isArray(filename) ? [] : {}) as T;
  }
  return JSON.parse(readFileSync(fp, "utf-8")) as T;
}

async function main() {
  console.log("Initializing Firebase Admin...");

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (projectId && clientEmail && privateKey) {
    initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  } else if (projectId) {
    initializeApp({ credential: applicationDefault(), projectId });
  } else {
    console.error("FIREBASE_PROJECT_ID is required. Set it in .env.local");
    process.exit(1);
  }

  const db = getFirestore();
  console.log(`Connected to project: ${projectId}\n`);

  // ── Semester config ──
  console.log("Seeding semester config...");
  const semester = readJSON<Record<string, unknown>>("semester.json");
  if (semester && Object.keys(semester).length > 0) {
    await db.collection("semester").doc("config").set(semester);
    console.log("  Written: semester/config\n");
  }

  // ── Subject catalog ──
  console.log("Seeding subject catalog...");
  await db.collection("app_settings").doc("subject_catalog").set({
    subjects: DEFAULT_SUBJECTS,
    updatedAt: new Date().toISOString(),
    updatedBy: "seed",
  });
  console.log(`  Written: app_settings/subject_catalog (${DEFAULT_SUBJECTS.length} subjects)\n`);

  // ── Teachers ──
  console.log("Seeding teachers...");
  const teachers = readJSON<Array<{ id: string }>>( "teachers.json");
  if (teachers.length > 0) {
    const batch = db.batch();
    teachers.forEach((t) => {
      batch.set(db.collection("teachers").doc(t.id), t);
    });
    await batch.commit();
    console.log(`  Written: ${teachers.length} teachers\n`);
  } else {
    console.log("  No teachers to seed\n");
  }

  // ── Absences ──
  console.log("Seeding absences...");
  const absences = readJSON<Array<{ id: string }>>("absences.json");
  if (absences.length > 0) {
    const batch = db.batch();
    absences.forEach((a) => {
      batch.set(db.collection("absences").doc(a.id), a);
    });
    await batch.commit();
    console.log(`  Written: ${absences.length} absences\n`);
  } else {
    console.log("  No absences to seed\n");
  }

  console.log("Seed complete!");
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
