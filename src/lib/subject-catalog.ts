import { getAdminFirestore } from "@/lib/firebase-admin";
import { DEFAULT_SUBJECTS } from "@/lib/constants";

export interface SubjectCatalogSettings {
  subjects: string[];
  updatedAt?: string;
  updatedBy?: string;
}

const SETTINGS_COLLECTION = "app_settings";
const SETTINGS_DOC_ID = "subject_catalog";
const REQUIRED_SUBJECTS = ["Portugues", "General"];

function normalizeSubject(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export function normalizeSubjectList(values: unknown[]): string[] {
  const seen = new Set<string>();
  const subjects: string[] = [];

  for (const rawValue of values) {
    const normalized = normalizeSubject(rawValue);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    subjects.push(normalized);
  }

  return subjects;
}

export function ensureRequiredSubjects(subjects: string[]): string[] {
  const next = [...subjects];
  const seen = new Set(next.map((subject) => subject.toLowerCase()));

  for (const requiredSubject of REQUIRED_SUBJECTS) {
    if (seen.has(requiredSubject.toLowerCase())) continue;
    next.push(requiredSubject);
  }

  return next;
}

function defaultCatalog(): SubjectCatalogSettings {
  return {
    subjects: ensureRequiredSubjects(normalizeSubjectList(DEFAULT_SUBJECTS)),
  };
}

export async function getSubjectCatalog(): Promise<SubjectCatalogSettings> {
  const doc = await getAdminFirestore()
    .collection(SETTINGS_COLLECTION)
    .doc(SETTINGS_DOC_ID)
    .get();

  if (!doc.exists) {
    return defaultCatalog();
  }

  const raw = doc.data() as Partial<SubjectCatalogSettings> | undefined;
  const normalized = normalizeSubjectList(Array.isArray(raw?.subjects) ? raw!.subjects : []);
  const subjects = ensureRequiredSubjects(
    normalized.length > 0 ? normalized : defaultCatalog().subjects
  );

  return {
    subjects,
    updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : undefined,
    updatedBy: typeof raw?.updatedBy === "string" ? raw.updatedBy : undefined,
  };
}

export async function saveSubjectCatalog(input: {
  subjects: unknown[];
  updatedBy?: string;
}): Promise<SubjectCatalogSettings> {
  const normalized = normalizeSubjectList(input.subjects);
  const subjects = ensureRequiredSubjects(
    normalized.length > 0 ? normalized : defaultCatalog().subjects
  );
  const payload: SubjectCatalogSettings = {
    subjects,
    updatedAt: new Date().toISOString(),
    ...(input.updatedBy ? { updatedBy: input.updatedBy } : {}),
  };

  await getAdminFirestore()
    .collection(SETTINGS_COLLECTION)
    .doc(SETTINGS_DOC_ID)
    .set(payload, { merge: true });

  return payload;
}
