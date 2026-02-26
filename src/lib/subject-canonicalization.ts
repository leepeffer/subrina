import type { ScheduleEntry } from "@/types";
import { inferSubjectFromClassName } from "@/lib/schedule";

export type CanonicalizationReason =
  | "non_instructional"
  | "exact_catalog_current_subject"
  | "exact_catalog_inferred_subject"
  | "alias_portugues"
  | "alias_mathematics"
  | "alias_english"
  | "alias_physical_education"
  | "alias_science"
  | "fallback_existing_subject"
  | "fallback_inferred_subject"
  | "fallback_class_name"
  | "empty";

export interface CanonicalizeScheduleOptions {
  nonInstructionalSubject?: string;
}

export interface CanonicalizeScheduleEntryResult {
  subject: string;
  canonical: boolean;
  unresolved: boolean;
  changed: boolean;
  reason: CanonicalizationReason;
  unresolvedToken?: string;
}

export interface CanonicalizeScheduleStats {
  totalRows: number;
  changedRows: number;
  canonicalRows: number;
  unresolvedRows: number;
  reasonCounts: Record<CanonicalizationReason, number>;
  unresolvedTokenCounts: Record<string, number>;
}

export interface CanonicalizeScheduleBatchResult {
  schedule: ScheduleEntry[];
  stats: CanonicalizeScheduleStats;
}

function topUnresolvedTokens(
  tokenCounts: Record<string, number>,
  limit = 3
): string[] {
  return Object.entries(tokenCounts)
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([token, count]) => `${token} (${count})`);
}

function emptyReasonCounts(): Record<CanonicalizationReason, number> {
  return {
    non_instructional: 0,
    exact_catalog_current_subject: 0,
    exact_catalog_inferred_subject: 0,
    alias_portugues: 0,
    alias_mathematics: 0,
    alias_english: 0,
    alias_physical_education: 0,
    alias_science: 0,
    fallback_existing_subject: 0,
    fallback_inferred_subject: 0,
    fallback_class_name: 0,
    empty: 0,
  };
}

function normalizeLookup(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildCatalogMap(subjectCatalog: string[]): Map<string, string> {
  const map = new Map<string, string>();

  subjectCatalog.forEach((subject) => {
    const trimmed = subject.trim();
    if (!trimmed) return;
    const key = normalizeLookup(trimmed);
    if (!key || map.has(key)) return;
    map.set(key, trimmed);
  });

  return map;
}

function findCatalogMatch(
  value: string,
  catalogMap: Map<string, string>
): string | undefined {
  const key = normalizeLookup(value);
  if (!key) return undefined;
  return catalogMap.get(key);
}

const NON_INSTRUCTIONAL_PATTERNS: RegExp[] = [
  /\brecess\b/i,
  /\blunch\b/i,
  /\bsnack\b/i,
  /\bnap\b/i,
  /\bdismissal\b/i,
  /\bbathroom\b/i,
  /\barrival\b/i,
  /\bpack\s*up\b/i,
  /\bmorning\s*routine\b/i,
  /\bmorning\s*meeting\b/i,
];

const CONSERVATIVE_ALIAS_RULES: Array<{
  reason: CanonicalizationReason;
  canonical: string;
  patterns: RegExp[];
}> = [
  {
    reason: "alias_portugues",
    canonical: "Portugues",
    patterns: [
      /\bport\b/i,
      /\bportuguese\b/i,
      /\bportugues\b/i,
      /\bspecial\s*port\b/i,
    ],
  },
  {
    reason: "alias_mathematics",
    canonical: "Mathematics",
    patterns: [
      /\bmath\b/i,
      /\bmath\s*support\b/i,
      /\bmathematics\b/i,
      /\balgebra\b/i,
      /\bgeometry\b/i,
      /\bcalculus\b/i,
      /\bpre\s*algebra\b/i,
      /\bpre\s*calculus\b/i,
    ],
  },
  {
    reason: "alias_english",
    canonical: "English",
    patterns: [/\benglish\b/i, /\bela\b/i, /\blanguage\s*arts\b/i],
  },
  {
    reason: "alias_physical_education",
    canonical: "Physical Education",
    patterns: [/\bpe\b/i, /\bp\s*e\b/i, /\bphysical\s*education\b/i],
  },
  {
    reason: "alias_science",
    canonical: "Science",
    patterns: [/\bscience\b/i, /\bsci\b/i],
  },
];

function resolveAliasCanonical(params: {
  normalizedContext: string;
  catalogMap: Map<string, string>;
}): { subject: string; reason: CanonicalizationReason } | undefined {
  for (const rule of CONSERVATIVE_ALIAS_RULES) {
    if (!rule.patterns.some((pattern) => pattern.test(params.normalizedContext))) {
      continue;
    }

    const canonical = findCatalogMatch(rule.canonical, params.catalogMap);
    if (!canonical) return undefined;
    return { subject: canonical, reason: rule.reason };
  }

  return undefined;
}

export function isCanonicalSubject(
  subject: string | undefined,
  subjectCatalog: string[]
): boolean {
  if (!subject?.trim()) return false;
  const catalogMap = buildCatalogMap(subjectCatalog);
  return Boolean(findCatalogMatch(subject, catalogMap));
}

export function canonicalizeScheduleEntrySubject(params: {
  className: string;
  subject?: string;
  subjectCatalog: string[];
  options?: CanonicalizeScheduleOptions;
}): CanonicalizeScheduleEntryResult {
  const className = params.className.trim();
  const currentSubject = params.subject?.trim() ?? "";
  const inferredSubject = inferSubjectFromClassName(className)?.trim() ?? "";
  const catalogMap = buildCatalogMap(params.subjectCatalog);
  const nonInstructionalTarget =
    params.options?.nonInstructionalSubject?.trim() || "General";
  const normalizedContext = normalizeLookup(
    [className, currentSubject, inferredSubject].filter(Boolean).join(" ")
  );

  const nonInstructionalCatalog = findCatalogMatch(nonInstructionalTarget, catalogMap);
  if (
    normalizedContext &&
    nonInstructionalCatalog &&
    NON_INSTRUCTIONAL_PATTERNS.some((pattern) => pattern.test(normalizedContext))
  ) {
    return {
      subject: nonInstructionalCatalog,
      canonical: true,
      unresolved: false,
      changed: currentSubject !== nonInstructionalCatalog,
      reason: "non_instructional",
    };
  }

  const exactCurrent = findCatalogMatch(currentSubject, catalogMap);
  if (exactCurrent) {
    return {
      subject: exactCurrent,
      canonical: true,
      unresolved: false,
      changed: currentSubject !== exactCurrent,
      reason: "exact_catalog_current_subject",
    };
  }

  const exactInferred = findCatalogMatch(inferredSubject, catalogMap);
  if (exactInferred) {
    return {
      subject: exactInferred,
      canonical: true,
      unresolved: false,
      changed: currentSubject !== exactInferred,
      reason: "exact_catalog_inferred_subject",
    };
  }

  const alias = resolveAliasCanonical({ normalizedContext, catalogMap });
  if (alias) {
    return {
      subject: alias.subject,
      canonical: true,
      unresolved: false,
      changed: currentSubject !== alias.subject,
      reason: alias.reason,
    };
  }

  if (currentSubject) {
    return {
      subject: currentSubject,
      canonical: false,
      unresolved: true,
      changed: false,
      reason: "fallback_existing_subject",
      unresolvedToken: currentSubject,
    };
  }

  if (inferredSubject) {
    return {
      subject: inferredSubject,
      canonical: false,
      unresolved: true,
      changed: true,
      reason: "fallback_inferred_subject",
      unresolvedToken: inferredSubject,
    };
  }

  if (className) {
    return {
      subject: className,
      canonical: false,
      unresolved: true,
      changed: true,
      reason: "fallback_class_name",
      unresolvedToken: className,
    };
  }

  return {
    subject: "",
    canonical: false,
    unresolved: true,
    changed: false,
    reason: "empty",
    unresolvedToken: "(empty)",
  };
}

export function canonicalizeScheduleEntries(
  schedule: ScheduleEntry[],
  subjectCatalog: string[],
  options?: CanonicalizeScheduleOptions
): CanonicalizeScheduleBatchResult {
  const stats: CanonicalizeScheduleStats = {
    totalRows: 0,
    changedRows: 0,
    canonicalRows: 0,
    unresolvedRows: 0,
    reasonCounts: emptyReasonCounts(),
    unresolvedTokenCounts: {},
  };

  const nextSchedule = schedule.map((entry) => {
    stats.totalRows += 1;

    const result = canonicalizeScheduleEntrySubject({
      className: entry.className,
      subject: entry.subject,
      subjectCatalog,
      options,
    });

    stats.reasonCounts[result.reason] += 1;
    if (result.changed) stats.changedRows += 1;
    if (result.canonical) stats.canonicalRows += 1;
    if (result.unresolved) {
      stats.unresolvedRows += 1;
      const token =
        result.unresolvedToken ??
        entry.subject?.trim() ??
        entry.className ??
        "(empty)";
      stats.unresolvedTokenCounts[token] = (stats.unresolvedTokenCounts[token] ?? 0) + 1;
    }

    return {
      ...entry,
      ...(result.subject ? { subject: result.subject } : {}),
    };
  });

  return {
    schedule: nextSchedule,
    stats,
  };
}

export function summarizeCanonicalizationWarning(params: {
  stats: CanonicalizeScheduleStats;
  context: string;
}): string | null {
  if (params.stats.unresolvedRows === 0) return null;
  const top = topUnresolvedTokens(params.stats.unresolvedTokenCounts);
  return top.length > 0
    ? `${params.context}: ${params.stats.unresolvedRows} row(s) unresolved for canonical subject; kept fallback values. Top tokens: ${top.join(", ")}.`
    : `${params.context}: ${params.stats.unresolvedRows} row(s) unresolved for canonical subject; kept fallback values.`;
}
