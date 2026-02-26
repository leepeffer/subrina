import { getAdminFirestore } from "@/lib/firebase-admin";
import type {
  Absence,
  DayOfWeek,
  Period,
  ScheduleCoverage,
  SemesterConfig,
  Teacher,
} from "@/types";
import { inferTeacherTypeFromLegacyTeacher } from "@/lib/teacher-types";
import { normalizeSemesterConfig } from "@/lib/bell-schedules";
import {
  normalizePeriodListForProfile,
  normalizePreKPeriodNumber,
} from "@/lib/pre-k-normalization";

function db() {
  return getAdminFirestore();
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as T;
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .map(([key, entryValue]) => [key, stripUndefinedDeep(entryValue)]);
    return Object.fromEntries(entries) as T;
  }

  return value;
}

const DAY_ORDER: Record<DayOfWeek, number> = {
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
};

function combineText(left: string | undefined, right: string | undefined): string {
  const a = typeof left === "string" ? left.trim() : "";
  const b = typeof right === "string" ? right.trim() : "";
  if (!a) return b;
  if (!b) return a;
  if (a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0) return a;
  return `${a} + ${b}`;
}

function mergeCoverageRequirement(
  left: ScheduleCoverage | undefined,
  right: ScheduleCoverage | undefined
): ScheduleCoverage | undefined {
  if (left === "requires_sub" || right === "requires_sub") return "requires_sub";
  if (left === "no_sub_required" || right === "no_sub_required") {
    return "no_sub_required";
  }
  return undefined;
}

function isPreKTeacherContext(params: {
  scheduleProfileId?: string;
  teacherType?: Teacher["teacherType"];
  schedule: Teacher["schedule"];
  availabilityPreferences: Teacher["availabilityPreferences"];
}): boolean {
  if (params.scheduleProfileId === "pre_k") return true;
  if (params.teacherType === "preschool_prek_teacher") return true;
  if (params.schedule.some((entry) => entry.period === 17)) return true;

  return (
    params.availabilityPreferences.preferNot.some((slot) => slot.period === 17) ||
    params.availabilityPreferences.preferYes.some((slot) => slot.period === 17)
  );
}

function normalizeTeacherScheduleForPreK(
  schedule: Teacher["schedule"]
): Teacher["schedule"] {
  const byDayPeriod = new Map<string, Teacher["schedule"][number]>();

  schedule.forEach((entry) => {
    const normalizedPeriod = normalizePreKPeriodNumber(entry.period);
    const key = `${entry.day}|${normalizedPeriod}`;
    const existing = byDayPeriod.get(key);

    if (!existing) {
      byDayPeriod.set(key, { ...entry, period: normalizedPeriod });
      return;
    }

    byDayPeriod.set(key, {
      ...existing,
      day: entry.day,
      period: normalizedPeriod,
      className: combineText(existing.className, entry.className),
      subject: combineText(existing.subject, entry.subject) || undefined,
      room: combineText(existing.room, entry.room) || undefined,
      coverageRequirement: mergeCoverageRequirement(
        existing.coverageRequirement,
        entry.coverageRequirement
      ),
    });
  });

  return [...byDayPeriod.values()].sort((left, right) => {
    if (left.day !== right.day) {
      return DAY_ORDER[left.day] - DAY_ORDER[right.day];
    }
    if (left.period !== right.period) return left.period - right.period;
    return left.className.localeCompare(right.className);
  });
}

function normalizeUnresolvedScheduleForPreK(
  unresolvedSchedule: NonNullable<Teacher["unresolvedSchedule"]>
): NonNullable<Teacher["unresolvedSchedule"]> {
  const byDayPeriod = new Map<
    string,
    NonNullable<Teacher["unresolvedSchedule"]>[number]
  >();

  unresolvedSchedule.forEach((entry) => {
    const normalizedPeriod = normalizePreKPeriodNumber(entry.period);
    const key = `${entry.day}|${normalizedPeriod}`;
    const existing = byDayPeriod.get(key);
    if (!existing) {
      byDayPeriod.set(key, { ...entry, period: normalizedPeriod });
      return;
    }

    byDayPeriod.set(key, {
      ...existing,
      period: normalizedPeriod,
      className: combineText(existing.className, entry.className),
      reason: combineText(existing.reason, entry.reason),
    });
  });

  return [...byDayPeriod.values()].sort((left, right) => {
    if (left.day !== right.day) {
      return DAY_ORDER[left.day] - DAY_ORDER[right.day];
    }
    if (left.period !== right.period) return left.period - right.period;
    return left.className.localeCompare(right.className);
  });
}

function normalizePreferenceSlotsForPreK(
  slots: Teacher["availabilityPreferences"]["preferNot"] | Teacher["availabilityPreferences"]["preferYes"]
) {
  const byDayPeriod = new Map<string, (typeof slots)[number]>();

  slots.forEach((slot) => {
    const normalizedPeriod = normalizePreKPeriodNumber(slot.period);
    const key = `${slot.day}|${normalizedPeriod}`;
    if (byDayPeriod.has(key)) return;
    byDayPeriod.set(key, { ...slot, period: normalizedPeriod });
  });

  return [...byDayPeriod.values()].sort((left, right) => {
    if (left.day !== right.day) {
      return DAY_ORDER[left.day] - DAY_ORDER[right.day];
    }
    return left.period - right.period;
  });
}

function normalizeAbsence(absence: Absence): Absence {
  const rawPeriods = Array.isArray(absence.periods) ? absence.periods : [];
  const rawAssignments = Array.isArray(absence.assignments)
    ? absence.assignments
    : [];
  const rawCoverageWindows = Array.isArray(absence.coverageWindows)
    ? absence.coverageWindows
    : [];
  const hasPreKCoverageWindows = rawCoverageWindows.some(
    (window) => window.profileId === "pre_k"
  );
  const hasLegacy17 =
    rawPeriods.includes(17) ||
    rawAssignments.some(
      (assignment) =>
        Array.isArray(assignment.periods) && assignment.periods.includes(17)
    ) ||
    rawCoverageWindows.some((window) => window.period === 17);
  const profileId = hasPreKCoverageWindows || hasLegacy17 ? "pre_k" : undefined;

  const periods = normalizePeriodListForProfile(profileId, rawPeriods as Period[]);
  const assignments = rawAssignments.map((assignment) => ({
    ...assignment,
    periods: normalizePeriodListForProfile(
      profileId,
      (Array.isArray(assignment.periods) ? assignment.periods : []) as Period[]
    ),
  }));
  const coverageWindows =
    rawCoverageWindows.length > 0
      ? rawCoverageWindows
          .map((window) => ({
            ...window,
            period:
              profileId === "pre_k" && window.profileId === "pre_k"
                ? normalizePreKPeriodNumber(window.period)
                : window.period,
          }))
          .filter(
            (window) =>
              Number.isInteger(window.period) &&
              window.period >= 1 &&
              window.period <= 24
          )
          .reduce<typeof rawCoverageWindows>((acc, window) => {
            const exists = acc.some(
              (entry) =>
                entry.profileId === window.profileId &&
                entry.period === window.period &&
                entry.start === window.start &&
                entry.end === window.end
            );
            if (!exists) acc.push(window);
            return acc;
          }, [])
          .sort((left, right) => {
            if (left.start !== right.start) {
              return left.start.localeCompare(right.start);
            }
            if (left.end !== right.end) return left.end.localeCompare(right.end);
            if (left.profileId !== right.profileId) {
              return left.profileId.localeCompare(right.profileId);
            }
            return left.period - right.period;
          })
      : undefined;

  return {
    ...absence,
    periods,
    assignments,
    ...(coverageWindows ? { coverageWindows } : {}),
  };
}

function normalizeTeacher(raw: Partial<Teacher> & { id: string }): Teacher {
  const now = new Date().toISOString();
  const availabilityPreferences = raw.availabilityPreferences ?? {
    preferNot: [],
    preferYes: [],
  };

  const teacherType =
    raw.teacherType ?? inferTeacherTypeFromLegacyTeacher(raw);
  const rawSchedule = Array.isArray(raw.schedule) ? raw.schedule : [];
  const rawUnresolvedSchedule = Array.isArray(raw.unresolvedSchedule)
    ? raw.unresolvedSchedule
    : [];
  const normalizedPreferences = {
    preferNot: availabilityPreferences.preferNot ?? [],
    preferYes: availabilityPreferences.preferYes ?? [],
  };
  const preKContext = isPreKTeacherContext({
    scheduleProfileId: raw.scheduleProfileId,
    teacherType,
    schedule: rawSchedule,
    availabilityPreferences: normalizedPreferences,
  });
  const schedule = preKContext
    ? normalizeTeacherScheduleForPreK(rawSchedule)
    : rawSchedule;
  const unresolvedSchedule = preKContext
    ? normalizeUnresolvedScheduleForPreK(rawUnresolvedSchedule)
    : rawUnresolvedSchedule;
  const availability = preKContext
    ? {
        preferNot: normalizePreferenceSlotsForPreK(normalizedPreferences.preferNot),
        preferYes: normalizePreferenceSlotsForPreK(normalizedPreferences.preferYes),
      }
    : normalizedPreferences;

  return stripUndefinedDeep({
    ...raw,
    id: raw.id,
    name: raw.name ?? "",
    nickname: typeof raw.nickname === "string" ? raw.nickname : "",
    email: raw.email ?? "",
    phone: raw.phone ?? "",
    teacherType,
    subjects: Array.isArray(raw.subjects)
      ? raw.subjects
          .filter((subject): subject is string => typeof subject === "string")
          .map((subject) => subject.trim())
          .filter(Boolean)
      : [],
    scheduleProfileId: raw.scheduleProfileId,
    schedule,
    unresolvedSchedule,
    availabilityPreferences: availability,
    maxSubsPerWeek:
      typeof raw.maxSubsPerWeek === "number" ? raw.maxSubsPerWeek : 5,
    notes: raw.notes ?? "",
    createdAt: raw.createdAt ?? now,
    updatedAt: raw.updatedAt ?? now,
  });
}

// ─── Teachers ─────────────────────────────────────────────────────────────────

export async function getTeachers(): Promise<Teacher[]> {
  const snap = await db().collection("teachers").get();
  return snap.docs.map((doc) => {
    const raw = doc.data() as Partial<Teacher>;
    return normalizeTeacher({ id: raw.id ?? doc.id, ...raw });
  });
}

export async function getTeacher(id: string): Promise<Teacher | undefined> {
  const doc = await db().collection("teachers").doc(id).get();
  if (!doc.exists) return undefined;
  const raw = doc.data() as Partial<Teacher>;
  return normalizeTeacher({ id: raw.id ?? doc.id, ...raw });
}

export async function saveTeachers(teachers: Teacher[]): Promise<void> {
  const firestore = db();
  const batch = firestore.batch();

  // Delete all existing
  const snap = await firestore.collection("teachers").get();
  snap.docs.forEach((doc) => batch.delete(doc.ref));

  // Write all new
  teachers.forEach((t) => {
    batch.set(firestore.collection("teachers").doc(t.id), normalizeTeacher(t));
  });

  await batch.commit();
}

export async function addTeacher(teacher: Teacher): Promise<void> {
  await db().collection("teachers").doc(teacher.id).set(normalizeTeacher(teacher));
}

export async function updateTeacher(
  id: string,
  updates: Partial<Teacher>
): Promise<Teacher | null> {
  const ref = db().collection("teachers").doc(id);
  const doc = await ref.get();
  if (!doc.exists) return null;

  const existing = normalizeTeacher(
    {
      id,
      ...(doc.data() as Partial<Teacher>),
    }
  );
  const updated = normalizeTeacher({
    ...existing,
    ...updates,
    updatedAt: new Date().toISOString(),
  });
  await ref.set(updated);
  return updated;
}

export async function deleteTeacher(id: string): Promise<boolean> {
  const ref = db().collection("teachers").doc(id);
  const doc = await ref.get();
  if (!doc.exists) return false;
  await ref.delete();
  return true;
}

// ─── Absences ─────────────────────────────────────────────────────────────────

export async function getAbsences(): Promise<Absence[]> {
  const snap = await db().collection("absences").get();
  return snap.docs.map((doc) => normalizeAbsence(doc.data() as Absence));
}

export async function getAbsence(id: string): Promise<Absence | undefined> {
  const doc = await db().collection("absences").doc(id).get();
  return doc.exists ? normalizeAbsence(doc.data() as Absence) : undefined;
}

export async function saveAbsences(absences: Absence[]): Promise<void> {
  const firestore = db();
  const batch = firestore.batch();

  const snap = await firestore.collection("absences").get();
  snap.docs.forEach((doc) => batch.delete(doc.ref));

  absences.forEach((a) => {
    batch.set(firestore.collection("absences").doc(a.id), normalizeAbsence(a));
  });

  await batch.commit();
}

export async function addAbsence(absence: Absence): Promise<void> {
  await db().collection("absences").doc(absence.id).set(normalizeAbsence(absence));
}

export async function findAbsencesByTeacherAndDate(
  teacherId: string,
  date: string
): Promise<Absence[]> {
  const snap = await db()
    .collection("absences")
    .where("teacherId", "==", teacherId)
    .where("date", "==", date)
    .get();

  return snap.docs.map((doc) => normalizeAbsence(doc.data() as Absence));
}

export async function updateAbsence(
  id: string,
  updates: Partial<Absence>
): Promise<Absence | null> {
  const ref = db().collection("absences").doc(id);
  const doc = await ref.get();
  if (!doc.exists) return null;

  const existing = normalizeAbsence(doc.data() as Absence);
  const updated = normalizeAbsence({
    ...existing,
    ...updates,
    updatedAt: new Date().toISOString(),
  });
  await ref.set(updated);
  return updated;
}

export async function deleteAbsence(id: string): Promise<boolean> {
  const ref = db().collection("absences").doc(id);
  const doc = await ref.get();
  if (!doc.exists) return false;
  await ref.delete();
  return true;
}

// ─── Semester ─────────────────────────────────────────────────────────────────

export async function getSemester(): Promise<SemesterConfig> {
  const doc = await db().collection("semester").doc("config").get();
  if (!doc.exists) {
    throw new Error("Semester config not found in Firestore. Run: npm run seed");
  }
  return normalizeSemesterConfig(doc.data() as SemesterConfig);
}

export async function saveSemester(config: SemesterConfig): Promise<void> {
  await db().collection("semester").doc("config").set(
    normalizeSemesterConfig(config)
  );
}
