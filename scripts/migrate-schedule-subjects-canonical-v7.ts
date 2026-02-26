/**
 * One-time canonical subject normalization migration (v7).
 *
 * - Canonicalizes teacher schedule subjects using the subject catalog + conservative aliases.
 * - Preserves className and keeps unresolved subjects as fallback values.
 * - Dry-run by default; write mode enabled with --execute.
 * - Writes local backups before any execute-mode writes.
 *
 * Usage:
 *   npm run migrate:schedule-subjects-canonical-v7
 *   npm run migrate:schedule-subjects-canonical-v7 -- --execute
 *   npm run migrate:schedule-subjects-canonical-v7 -- --execute --backup-dir ./backups/custom-folder
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { mkdir, writeFile } from "node:fs/promises";
import path, { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Teacher } from "../src/types";
import {
  canonicalizeScheduleEntries,
  type CanonicalizeScheduleStats,
} from "../src/lib/subject-canonicalization";
import { getSubjectCatalog, saveSubjectCatalog } from "../src/lib/subject-catalog";

interface LegacyTeacher extends Partial<Teacher> {
  id: string;
}

interface ParsedArgs {
  execute: boolean;
  backupDir?: string;
}

export interface MigrationSummary {
  teachersScanned: number;
  teachersChanged: number;
  rowsScanned: number;
  rowsChanged: number;
  canonicalRows: number;
  unresolvedRows: number;
  unresolvedTokenCounts: Record<string, number>;
  subjectCatalogCount: number;
  willPersistGeneral: boolean;
}

export interface MigrationPlan {
  teacherUpdatesById: Map<string, Teacher>;
  summary: MigrationSummary;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    execute: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--execute") {
      parsed.execute = true;
      continue;
    }
    if (token === "--backup-dir") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--backup-dir requires a path value");
      }
      parsed.backupDir = next;
      i += 1;
    }
  }

  return parsed;
}

function normalizeLookup(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function hasSubject(subjects: unknown[], target: string): boolean {
  const normalizedTarget = normalizeLookup(target);
  return subjects.some((value) => {
    if (typeof value !== "string") return false;
    return normalizeLookup(value) === normalizedTarget;
  });
}

function mergeTokenCounts(
  base: Record<string, number>,
  next: Record<string, number>
): Record<string, number> {
  const merged = { ...base };
  Object.entries(next).forEach(([token, count]) => {
    merged[token] = (merged[token] ?? 0) + count;
  });
  return merged;
}

function isTeacherUpdateRequired(stats: CanonicalizeScheduleStats): boolean {
  return stats.changedRows > 0;
}

export function planTeacherScheduleSubjectCanonicalization(params: {
  teachers: LegacyTeacher[];
  subjectCatalog: string[];
  nowIso: string;
  willPersistGeneral: boolean;
}): MigrationPlan {
  const teacherUpdatesById = new Map<string, Teacher>();

  let rowsScanned = 0;
  let rowsChanged = 0;
  let canonicalRows = 0;
  let unresolvedRows = 0;
  let unresolvedTokenCounts: Record<string, number> = {};

  params.teachers.forEach((teacher) => {
    const schedule = Array.isArray(teacher.schedule) ? teacher.schedule : [];
    const canonicalized = canonicalizeScheduleEntries(schedule, params.subjectCatalog);

    rowsScanned += canonicalized.stats.totalRows;
    rowsChanged += canonicalized.stats.changedRows;
    canonicalRows += canonicalized.stats.canonicalRows;
    unresolvedRows += canonicalized.stats.unresolvedRows;
    unresolvedTokenCounts = mergeTokenCounts(
      unresolvedTokenCounts,
      canonicalized.stats.unresolvedTokenCounts
    );

    if (!isTeacherUpdateRequired(canonicalized.stats)) return;

    teacherUpdatesById.set(teacher.id, {
      ...(teacher as Teacher),
      schedule: canonicalized.schedule,
      updatedAt: params.nowIso,
    });
  });

  return {
    teacherUpdatesById,
    summary: {
      teachersScanned: params.teachers.length,
      teachersChanged: teacherUpdatesById.size,
      rowsScanned,
      rowsChanged,
      canonicalRows,
      unresolvedRows,
      unresolvedTokenCounts,
      subjectCatalogCount: params.subjectCatalog.length,
      willPersistGeneral: params.willPersistGeneral,
    },
  };
}

function topCounts(map: Record<string, number>, limit = 12): Array<[string, number]> {
  return Object.entries(map)
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit);
}

function buildDefaultBackupDir(nowIso: string): string {
  const stamp = nowIso.replace(/[:.]/g, "-");
  return path.join(process.cwd(), "backups", `schedule-subjects-canonical-v7-${stamp}`);
}

async function writeBackupSnapshot(params: {
  backupDir: string;
  teachersBefore: LegacyTeacher[];
  subjectCatalogBefore: {
    exists: boolean;
    data: unknown;
    effectiveSubjects: string[];
  };
}): Promise<void> {
  await mkdir(params.backupDir, { recursive: true });

  await Promise.all([
    writeFile(
      path.join(params.backupDir, "teachers.before.json"),
      `${JSON.stringify(params.teachersBefore, null, 2)}\n`,
      "utf8"
    ),
    writeFile(
      path.join(params.backupDir, "subject-catalog.before.json"),
      `${JSON.stringify(params.subjectCatalogBefore, null, 2)}\n`,
      "utf8"
    ),
  ]);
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

async function commitWritesInBatches(writes: Array<{
  ref: FirebaseFirestore.DocumentReference;
  data: unknown;
}>): Promise<void> {
  if (writes.length === 0) return;
  const db = getFirestore();
  const BATCH_LIMIT = 450;

  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const chunk = writes.slice(i, i + BATCH_LIMIT);
    const batch = db.batch();
    chunk.forEach((write) => batch.set(write.ref, write.data));
    await batch.commit();
  }
}

async function run(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  await initFirestore();

  const db = getFirestore();
  const nowIso = new Date().toISOString();

  const [teacherSnap, rawSubjectCatalogDoc, effectiveSubjectCatalog] = await Promise.all([
    db.collection("teachers").get(),
    db.collection("app_settings").doc("subject_catalog").get(),
    getSubjectCatalog(),
  ]);

  const teachersRaw = teacherSnap.docs.map((doc) => ({
    ...(doc.data() as LegacyTeacher),
    id: doc.id,
  }));

  const rawCatalogSubjects = Array.isArray(rawSubjectCatalogDoc.data()?.subjects)
    ? (rawSubjectCatalogDoc.data()?.subjects as unknown[])
    : [];
  const catalogHasGeneral = hasSubject(rawCatalogSubjects, "General");

  const plan = planTeacherScheduleSubjectCanonicalization({
    teachers: teachersRaw,
    subjectCatalog: effectiveSubjectCatalog.subjects,
    nowIso,
    willPersistGeneral: !catalogHasGeneral,
  });

  console.log("Schedule Subjects Canonicalization v7");
  console.log("=================================");
  console.log(`Teachers scanned: ${plan.summary.teachersScanned}`);
  console.log(`Teachers changed: ${plan.summary.teachersChanged}`);
  console.log(`Rows scanned: ${plan.summary.rowsScanned}`);
  console.log(`Rows changed: ${plan.summary.rowsChanged}`);
  console.log(`Canonical rows: ${plan.summary.canonicalRows}`);
  console.log(`Unresolved rows: ${plan.summary.unresolvedRows}`);
  console.log(`Catalog subjects: ${plan.summary.subjectCatalogCount}`);
  console.log(
    `General present in persisted catalog: ${catalogHasGeneral ? "yes" : "no"}`
  );
  if (plan.summary.willPersistGeneral) {
    console.log("Execute mode will persist required subject: General");
  }

  const unresolvedTop = topCounts(plan.summary.unresolvedTokenCounts);
  if (unresolvedTop.length > 0) {
    console.log("");
    console.log("Top unresolved tokens:");
    unresolvedTop.forEach(([token, count]) => {
      console.log(`- ${token}: ${count}`);
    });
  }

  if (!args.execute) {
    console.log("");
    console.log("Dry-run complete. No changes written. Re-run with --execute to apply.");
    return;
  }

  const backupDir = args.backupDir
    ? path.resolve(args.backupDir)
    : buildDefaultBackupDir(nowIso);

  await writeBackupSnapshot({
    backupDir,
    teachersBefore: teachersRaw,
    subjectCatalogBefore: {
      exists: rawSubjectCatalogDoc.exists,
      data: rawSubjectCatalogDoc.exists ? rawSubjectCatalogDoc.data() : null,
      effectiveSubjects: effectiveSubjectCatalog.subjects,
    },
  });

  if (!catalogHasGeneral) {
    await saveSubjectCatalog({
      subjects: effectiveSubjectCatalog.subjects,
      updatedBy: "migration:schedule-subjects-canonical-v7",
    });
  }

  const writes: Array<{ ref: FirebaseFirestore.DocumentReference; data: unknown }> = [];
  teacherSnap.docs.forEach((doc) => {
    const updatedTeacher = plan.teacherUpdatesById.get(doc.id);
    if (!updatedTeacher) return;
    writes.push({ ref: doc.ref, data: updatedTeacher });
  });

  await commitWritesInBatches(writes);

  console.log("");
  console.log(`Backup snapshot written: ${backupDir}`);
  console.log(`Migration complete. Wrote ${writes.length} teacher document(s).`);
}

const isDirectRun = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(resolve(entry)).href;
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  run().catch((error) => {
    console.error("Schedule subjects canonicalization v7 migration failed:", error);
    process.exit(1);
  });
}
