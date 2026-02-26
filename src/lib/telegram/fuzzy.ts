import type { Teacher } from "@/types";

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix: number[][] = [];

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      const cost = b[i - 1] === a[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  return matrix[b.length][a.length];
}

function fuzzyScore(teacherName: string, query: string): number {
  const normName = normalize(teacherName);
  const normQuery = normalize(query);

  if (!normQuery) return 0;

  // Exact match
  if (normName === normQuery) return 100;

  // Name starts with query
  if (normName.startsWith(normQuery)) return 90;

  const nameParts = normName.split(/\s+/);
  const queryParts = normQuery.split(/\s+/);

  // All query words match a name part prefix
  const allPartsMatch = queryParts.every((qp) =>
    nameParts.some((np) => np.startsWith(qp))
  );
  if (allPartsMatch && queryParts.length > 1) return 85;

  // Any name part starts with query (single-word query)
  if (nameParts.some((p) => p.startsWith(normQuery))) return 80;

  // Query is contained in name
  if (normName.includes(normQuery)) return 70;

  // Single query word matches a name part prefix
  if (allPartsMatch) return 75;

  // Levenshtein distance on individual name parts
  const bestPartDistance = Math.min(
    ...nameParts.map((p) => levenshtein(p, normQuery))
  );
  if (bestPartDistance <= 1) return 55;
  if (bestPartDistance <= 2) return 40;

  return 0;
}

export interface FuzzyMatch {
  teacher: Teacher;
  score: number;
}

export function searchTeachers(
  teachers: Teacher[],
  query: string
): FuzzyMatch[] {
  return teachers
    .map((teacher) => ({ teacher, score: fuzzyScore(teacher.name, query) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}
