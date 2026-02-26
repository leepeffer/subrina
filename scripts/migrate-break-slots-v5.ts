/**
 * One-time break slot migration (v5).
 *
 * - Updates built-in secondary and elementary profiles to include break rows.
 * - Remaps existing teacher/absence period numbers from legacy 8-slot profiles.
 * - Supports dry-run by default and write mode via --execute.
 *
 * Usage:
 *   npm run migrate:break-slots-v5
 *   npm run migrate:break-slots-v5 -- --execute
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  getDefaultScheduleProfiles,
  normalizeSemesterConfig,
  resolveTeacherScheduleProfileId,
} from "../src/lib/bell-schedules";
import { inferTeacherTypeFromLegacyTeacher } from "../src/lib/teacher-types";
import type {
  Absence,
  DayOfWeek,
  Period,
  ScheduleProfile,
  SemesterConfig,
  Teacher,
} from "../src/types";

type BuiltInMigratedProfile = "secondary" | "elementary";

export const LEGACY_SECONDARY_PERIOD_MAP: Readonly<Record<number, number>> = {
  1: 1,
  2: 2,
  3: 4,
  4: 5,
  5: 6,
  6: 8,
  7: 9,
  8: 10,
};

export const LEGACY_ELEMENTARY_PERIOD_MAP: Readonly<Record<number, number>> = {
  1: 1,
  2: 2,
  3: 4,
  4: 5,
  5: 7,
  6: 8,
  7: 10,
  8: 11,
};

const DAY_ORDER: Record<DayOfWeek, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
};

interface LegacyTeacher extends Partial<Teacher> {
  id: string;
}

interface LegacyAbsence extends Partial<Absence> {
  id: string;
}

interface MigrationSummary {
  secondaryNeedsRemap: boolean;
  elementaryNeedsRemap: boolean;
  semesterChanged: boolean;
  teachersChangedByProfile: Record<BuiltInMigratedProfile, number>;
  absencesChangedByProfile: Record<BuiltInMigratedProfile, number>;
  teachersChangedTotal: number;
  absencesChangedTotal: number;
}

function parseArgs(argv: string[]): { execute: boolean } {
  return {
    execute: argv.includes("--execute"),
  };
}

export function shouldRemapLegacyProfilePeriods(
  profileId: BuiltInMigratedProfile,
  periodCount: number
): boolean {
  if (profileId === "secondary") return periodCount === 8;
  return periodCount === 8;
}

export function mapLegacyPeriodForProfile(
  profileId: BuiltInMigratedProfile,
  period: number
): number {
  if (profileId === "secondary") {
    return LEGACY_SECONDARY_PERIOD_MAP[period] ?? period;
  }
  return LEGACY_ELEMENTARY_PERIOD_MAP[period] ?? period;
}

export function remapLegacyPeriodListForProfile(
  profileId: BuiltInMigratedProfile,
  periods: number[]
): number[] {
  return [...new Set(periods.map((period) => mapLegacyPeriodForProfile(profileId, period)))]
    .sort((a, b) => a - b);
}

function isBuiltInMigratedProfile(value: unknown): value is BuiltInMigratedProfile {
  return value === "secondary" || value === "elementary";
}

function toTeacherType(teacher: LegacyTeacher): Teacher["teacherType"] {
  return teacher.teacherType ?? inferTeacherTypeFromLegacyTeacher(teacher);
}

function sortByDayThenPeriod<T extends { day: DayOfWeek; period: number }>(rows: T[]): T[] {
  return [...rows].sort((left, right) => {
    if (left.day !== right.day) return DAY_ORDER[left.day] - DAY_ORDER[right.day];
    return left.period - right.period;
  });
}

function remapTeacherScheduleRows(
  rows: Teacher["schedule"],
  profileId: BuiltInMigratedProfile
): Teacher["schedule"] {
  const deduped = new Map<string, Teacher["schedule"][number]>();

  rows.forEach((row) => {
    const nextPeriod = mapLegacyPeriodForProfile(profileId, row.period);
    const key = `${row.day}|${nextPeriod}`;
    if (deduped.has(key)) return;
    deduped.set(key, { ...row, period: nextPeriod as Period });
  });

  return sortByDayThenPeriod([...deduped.values()]);
}

function remapTeacherUnresolvedRows(
  rows: NonNullable<Teacher["unresolvedSchedule"]>,
  profileId: BuiltInMigratedProfile
): NonNullable<Teacher["unresolvedSchedule"]> {
  const deduped = new Map<string, NonNullable<Teacher["unresolvedSchedule"]>[number]>();

  rows.forEach((row) => {
    const nextPeriod = mapLegacyPeriodForProfile(profileId, row.period);
    const key = `${row.day}|${nextPeriod}`;
    if (deduped.has(key)) return;
    deduped.set(key, { ...row, period: nextPeriod as Period });
  });

  return sortByDayThenPeriod([...deduped.values()]);
}

function remapPreferenceRows(
  rows: Teacher["availabilityPreferences"]["preferNot"] | Teacher["availabilityPreferences"]["preferYes"],
  profileId: BuiltInMigratedProfile
) {
  const deduped = new Map<string, (typeof rows)[number]>();

  rows.forEach((row) => {
    const nextPeriod = mapLegacyPeriodForProfile(profileId, row.period);
    const key = `${row.day}|${nextPeriod}`;
    if (deduped.has(key)) return;
    deduped.set(key, { ...row, period: nextPeriod as Period });
  });

  return sortByDayThenPeriod([...deduped.values()]);
}

function inferAbsenceProfileId(params: {
  absence: LegacyAbsence;
  teacherById: Map<string, LegacyTeacher>;
  semester: SemesterConfig;
}): BuiltInMigratedProfile | undefined {
  const coverageProfiles = new Set(
    (params.absence.coverageWindows ?? [])
      .map((window) => window.profileId)
      .filter((profileId) => isBuiltInMigratedProfile(profileId))
  );

  if (coverageProfiles.size === 1) {
    return [...coverageProfiles][0];
  }

  if (coverageProfiles.size > 1) {
    return undefined;
  }

  const teacherId = params.absence.teacherId;
  if (!teacherId) return undefined;

  const teacher = params.teacherById.get(teacherId);
  if (!teacher) return undefined;

  const resolved = resolveTeacherScheduleProfileId(
    {
      teacherType: toTeacherType(teacher),
      scheduleProfileId: teacher.scheduleProfileId,
    },
    params.semester
  );

  return isBuiltInMigratedProfile(resolved) ? resolved : undefined;
}

function dedupeCoverageWindows(windows: NonNullable<Absence["coverageWindows"]>) {
  const deduped = new Map<string, (typeof windows)[number]>();
  windows.forEach((window) => {
    const key = `${window.profileId}|${window.period}|${window.start}|${window.end}`;
    if (deduped.has(key)) return;
    deduped.set(key, window);
  });
  return [...deduped.values()];
}

function getBuiltInProfilePeriodCount(
  semester: SemesterConfig,
  profileId: BuiltInMigratedProfile
): number {
  const profile = (semester.scheduleProfiles ?? []).find((item) => item.id === profileId);
  return profile?.periodTimes.length ?? 0;
}

function upsertBreakProfiles(semester: SemesterConfig): SemesterConfig {
  const defaultsById = new Map(
    getDefaultScheduleProfiles().map((profile) => [profile.id, profile] as const)
  );

  const replacedProfiles = (semester.scheduleProfiles ?? []).map((profile) => {
    if (!isBuiltInMigratedProfile(profile.id)) return profile;
    return defaultsById.get(profile.id) as ScheduleProfile;
  });

  const withProfiles = {
    ...semester,
    scheduleProfiles: replacedProfiles,
  };

  return normalizeSemesterConfig(withProfiles);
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
  const { execute } = parseArgs(process.argv.slice(2));
  await initFirestore();
  const db = getFirestore();

  const semesterRef = db.collection("semester").doc("config");
  const semesterSnap = await semesterRef.get();
  if (!semesterSnap.exists) {
    throw new Error("Semester config not found.");
  }

  const semesterRaw = semesterSnap.data() as SemesterConfig;
  const semesterBefore = normalizeSemesterConfig(semesterRaw);
  const secondaryNeedsRemap = shouldRemapLegacyProfilePeriods(
    "secondary",
    getBuiltInProfilePeriodCount(semesterBefore, "secondary")
  );
  const elementaryNeedsRemap = shouldRemapLegacyProfilePeriods(
    "elementary",
    getBuiltInProfilePeriodCount(semesterBefore, "elementary")
  );

  const semesterAfter = upsertBreakProfiles(semesterBefore);
  const semesterChanged =
    JSON.stringify(semesterBefore) !== JSON.stringify(semesterAfter);

  const teacherSnap = await db.collection("teachers").get();
  const teachersRaw = teacherSnap.docs.map((doc) => ({
    ...(doc.data() as LegacyTeacher),
    id: doc.id,
  }));
  const teacherById = new Map(teachersRaw.map((teacher) => [teacher.id, teacher]));
  const nowIso = new Date().toISOString();

  const teachersChangedByProfile: Record<BuiltInMigratedProfile, number> = {
    secondary: 0,
    elementary: 0,
  };
  const absencesChangedByProfile: Record<BuiltInMigratedProfile, number> = {
    secondary: 0,
    elementary: 0,
  };

  const teacherWrites: Array<{ ref: FirebaseFirestore.DocumentReference; data: Teacher }> = [];

  teacherSnap.docs.forEach((doc) => {
    const teacher = {
      ...(doc.data() as LegacyTeacher),
      id: doc.id,
    };
    const resolvedProfileId = resolveTeacherScheduleProfileId(
      {
        teacherType: toTeacherType(teacher),
        scheduleProfileId: teacher.scheduleProfileId,
      },
      semesterBefore
    );

    if (!isBuiltInMigratedProfile(resolvedProfileId)) return;
    if (resolvedProfileId === "secondary" && !secondaryNeedsRemap) return;
    if (resolvedProfileId === "elementary" && !elementaryNeedsRemap) return;

    const schedule = Array.isArray(teacher.schedule) ? teacher.schedule : [];
    const unresolvedSchedule = Array.isArray(teacher.unresolvedSchedule)
      ? teacher.unresolvedSchedule
      : [];
    const preferences = teacher.availabilityPreferences ?? {
      preferNot: [],
      preferYes: [],
    };
    const preferNot = Array.isArray(preferences.preferNot) ? preferences.preferNot : [];
    const preferYes = Array.isArray(preferences.preferYes) ? preferences.preferYes : [];

    const remappedSchedule = remapTeacherScheduleRows(schedule, resolvedProfileId);
    const remappedUnresolved = remapTeacherUnresolvedRows(
      unresolvedSchedule,
      resolvedProfileId
    );
    const remappedPreferNot = remapPreferenceRows(preferNot, resolvedProfileId);
    const remappedPreferYes = remapPreferenceRows(preferYes, resolvedProfileId);

    const changed =
      JSON.stringify(schedule) !== JSON.stringify(remappedSchedule) ||
      JSON.stringify(unresolvedSchedule) !== JSON.stringify(remappedUnresolved) ||
      JSON.stringify(preferNot) !== JSON.stringify(remappedPreferNot) ||
      JSON.stringify(preferYes) !== JSON.stringify(remappedPreferYes);

    if (!changed) return;

    teachersChangedByProfile[resolvedProfileId] += 1;
    const hasUnresolved =
      Array.isArray(teacher.unresolvedSchedule) || remappedUnresolved.length > 0;
    teacherWrites.push({
      ref: doc.ref,
      data: {
        ...(teacher as Teacher),
        schedule: remappedSchedule,
        ...(hasUnresolved ? { unresolvedSchedule: remappedUnresolved } : {}),
        availabilityPreferences: {
          preferNot: remappedPreferNot,
          preferYes: remappedPreferYes,
        },
        updatedAt: nowIso,
      },
    });
  });

  const absenceSnap = await db.collection("absences").get();
  const absenceWrites: Array<{ ref: FirebaseFirestore.DocumentReference; data: Absence }> = [];

  absenceSnap.docs.forEach((doc) => {
    const absence = {
      ...(doc.data() as LegacyAbsence),
      id: doc.id,
    };
    const profileId = inferAbsenceProfileId({
      absence,
      teacherById,
      semester: semesterBefore,
    });

    if (!profileId) return;
    if (profileId === "secondary" && !secondaryNeedsRemap) return;
    if (profileId === "elementary" && !elementaryNeedsRemap) return;

    const periods = Array.isArray(absence.periods) ? absence.periods : [];
    const assignments = Array.isArray(absence.assignments) ? absence.assignments : [];
    const coverageWindows = Array.isArray(absence.coverageWindows)
      ? absence.coverageWindows
      : [];

    const remappedPeriods = remapLegacyPeriodListForProfile(profileId, periods);
    const remappedAssignments = assignments.map((assignment) => ({
      ...assignment,
      periods: remapLegacyPeriodListForProfile(profileId, assignment.periods ?? []),
    }));
    const remappedCoverageWindows = dedupeCoverageWindows(
      coverageWindows.map((window) =>
        window.profileId === profileId
          ? {
              ...window,
              period: mapLegacyPeriodForProfile(profileId, window.period) as Period,
            }
          : window
      )
    );

    const changed =
      JSON.stringify(periods) !== JSON.stringify(remappedPeriods) ||
      JSON.stringify(assignments) !== JSON.stringify(remappedAssignments) ||
      JSON.stringify(coverageWindows) !== JSON.stringify(remappedCoverageWindows);

    if (!changed) return;

    absencesChangedByProfile[profileId] += 1;
    const hasCoverageWindows =
      Array.isArray(absence.coverageWindows) || remappedCoverageWindows.length > 0;
    absenceWrites.push({
      ref: doc.ref,
      data: {
        ...(absence as Absence),
        periods: remappedPeriods as Period[],
        assignments: remappedAssignments,
        ...(hasCoverageWindows
          ? { coverageWindows: remappedCoverageWindows }
          : {}),
        updatedAt: nowIso,
      },
    });
  });

  const summary: MigrationSummary = {
    secondaryNeedsRemap,
    elementaryNeedsRemap,
    semesterChanged,
    teachersChangedByProfile,
    absencesChangedByProfile,
    teachersChangedTotal: teacherWrites.length,
    absencesChangedTotal: absenceWrites.length,
  };

  console.log("Break Slots v5 Migration");
  console.log("========================");
  console.log(
    `Secondary profile periods: ${
      getBuiltInProfilePeriodCount(semesterBefore, "secondary")
    } -> ${getBuiltInProfilePeriodCount(semesterAfter, "secondary")} (${secondaryNeedsRemap ? "legacy-8 detected" : "already migrated"})`
  );
  console.log(
    `Elementary profile periods: ${
      getBuiltInProfilePeriodCount(semesterBefore, "elementary")
    } -> ${getBuiltInProfilePeriodCount(semesterAfter, "elementary")} (${elementaryNeedsRemap ? "legacy-8 detected" : "already migrated"})`
  );
  console.log("");
  console.log("Sample period remaps:");
  console.log(
    "Secondary: 1->1, 2->2, 3->4, 4->5, 5->6, 6->8, 7->9, 8->10"
  );
  console.log(
    "Elementary: 1->1, 2->2, 3->4, 4->5, 5->7, 6->8, 7->10, 8->11"
  );
  console.log("");
  console.log(`Semester config changed: ${summary.semesterChanged ? "yes" : "no"}`);
  console.log(
    `Teachers changed: ${summary.teachersChangedTotal} (secondary=${summary.teachersChangedByProfile.secondary}, elementary=${summary.teachersChangedByProfile.elementary})`
  );
  console.log(
    `Absences changed: ${summary.absencesChangedTotal} (secondary=${summary.absencesChangedByProfile.secondary}, elementary=${summary.absencesChangedByProfile.elementary})`
  );

  if (!execute) {
    console.log("");
    console.log("Dry-run complete. No changes written. Re-run with --execute to apply.");
    return;
  }

  const writes: Array<{ ref: FirebaseFirestore.DocumentReference; data: unknown }> = [];
  if (summary.semesterChanged) {
    writes.push({ ref: semesterRef, data: semesterAfter });
  }
  teacherWrites.forEach((write) => writes.push(write));
  absenceWrites.forEach((write) => writes.push(write));

  await commitWritesInBatches(writes);
  console.log("");
  console.log(`Migration complete. Wrote ${writes.length} document(s).`);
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
    console.error("Break slot v5 migration failed:", error);
    process.exit(1);
  });
}
