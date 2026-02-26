import type { DayOfWeek, Period, SemesterConfig } from "@/types";
import { normalizeAbsenceIntent, normalizeTelegramIntent } from "./intent-normalizer";
import type { DateSpec, ParsedTelegramIntent } from "./types";

// ─── Date extraction ─────────────────────────────────────────────────────────

interface DateResult {
  dateSpec: DateSpec | null;
  remaining: string;
}

interface ExtractDateOptions {
  defaultToToday: boolean;
}

const ISO_DATE_REGEX = /\b(\d{4}-\d{2}-\d{2})\b/;

const RANGE_PATTERNS = [
  /\bfrom\s*(\d{4}-\d{2}-\d{2})\s*(?:to|-)\s*(\d{4}-\d{2}-\d{2})\b/i,
  /\bde\s*(\d{4}-\d{2}-\d{2})\s*(?:a|-)\s*(\d{4}-\d{2}-\d{2})\b/i,
];

const WEEKDAY_MAP: Array<{ pattern: RegExp; day: DayOfWeek; token: string }> = [
  { pattern: /\bmonday\b/i, day: "monday", token: "monday" },
  { pattern: /\btuesday\b/i, day: "tuesday", token: "tuesday" },
  { pattern: /\bwednesday\b/i, day: "wednesday", token: "wednesday" },
  { pattern: /\bthursday\b/i, day: "thursday", token: "thursday" },
  { pattern: /\bfriday\b/i, day: "friday", token: "friday" },
];

function extractRecurringDateSpec(text: string): DateResult | null {
  const everyMatch = text.match(/\bevery\s+([a-z]+)/i);
  if (!everyMatch) return null;

  const weekdayHit = WEEKDAY_MAP.find((item) =>
    item.pattern.test(everyMatch[0].replace("every", ""))
  );
  if (!weekdayHit) return null;

  const untilMatch = text.match(/\buntil\s*(\d{4}-\d{2}-\d{2})\b/i);
  const startMatch = text.match(/\bstarting\s*(\d{4}-\d{2}-\d{2})\b/i);

  let remaining = text.replace(everyMatch[0], " ");
  if (untilMatch) remaining = remaining.replace(untilMatch[0], " ");
  if (startMatch) remaining = remaining.replace(startMatch[0], " ");

  return {
    dateSpec: {
      kind: "recurring",
      weekdays: [weekdayHit.day],
      startDate: startMatch?.[1],
      endDate: untilMatch?.[1],
      intervalWeeks: 1,
    },
    remaining: remaining.trim(),
  };
}

function extractWeekdayListDateSpec(text: string): DateResult | null {
  if (/\bevery\s+/i.test(text)) return null;

  const weekdays: DayOfWeek[] = [];
  for (const weekday of WEEKDAY_MAP) {
    if (weekday.pattern.test(text)) {
      weekdays.push(weekday.day);
    }
  }
  if (weekdays.length === 0) return null;

  const uniqueWeekdays = [...new Set(weekdays)];
  const nextWeekMatch = text.match(/\bnext\s+week\b/i);
  const currentWeekMatch = text.match(/\b(?:this|current)\s+week\b/i);

  let remaining = text;
  for (const weekday of WEEKDAY_MAP) {
    remaining = remaining.replace(new RegExp(`\\b${weekday.token}\\b`, "gi"), " ");
  }
  if (nextWeekMatch) {
    remaining = remaining.replace(nextWeekMatch[0], " ");
  }
  if (currentWeekMatch) {
    remaining = remaining.replace(currentWeekMatch[0], " ");
  }

  return {
    dateSpec: {
      kind: "weekday_list",
      weekdays: uniqueWeekdays,
      ...(nextWeekMatch
        ? { weekRef: "next_week" as const }
        : currentWeekMatch
          ? { weekRef: "current_week" as const }
          : {}),
    },
    remaining: remaining.trim(),
  };
}

function extractDate(text: string, options: ExtractDateOptions): DateResult {
  for (const pattern of RANGE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return {
        dateSpec: {
          kind: "range",
          startDate: match[1],
          endDate: match[2],
        },
        remaining: text.replace(match[0], " ").trim(),
      };
    }
  }

  const recurring = extractRecurringDateSpec(text);
  if (recurring) return recurring;

  if (/\btoday\b/i.test(text) || /\bhoje\b/i.test(text)) {
    return {
      dateSpec: { kind: "single", relative: "today" },
      remaining: text.replace(/\btoday\b|\bhoje\b/gi, " ").trim(),
    };
  }

  if (/\btomorrow\b/i.test(text) || /\bamanh[ãa]?\b/i.test(text)) {
    return {
      dateSpec: { kind: "single", relative: "tomorrow" },
      remaining: text.replace(/\btomorrow\b|\bamanh[ãa]?\b/gi, " ").trim(),
    };
  }

  const isoMatch = text.match(ISO_DATE_REGEX);
  if (isoMatch) {
    return {
      dateSpec: { kind: "single", date: isoMatch[1] },
      remaining: text.replace(isoMatch[0], " ").trim(),
    };
  }

  const weekdayList = extractWeekdayListDateSpec(text);
  if (weekdayList) return weekdayList;

  if (options.defaultToToday) {
    return { dateSpec: { kind: "single", relative: "today" }, remaining: text };
  }

  return { dateSpec: null, remaining: text };
}

// ─── Period extraction ───────────────────────────────────────────────────────

const ALL_DAY_PATTERNS = [
  /\ball\s*day\b/i,
  /\bo\s*dia\s*todo\b/i,
  /\bdia\s*inteiro\b/i,
  /\bfull\s*day\b/i,
  /\btodos\s*(?:os\s*)?(?:periodos|aulas|horarios)\b/i,
];

const PERIOD_LIST_PATTERNS = [
  /\bperiods?\s+([\d,\s&and]+)/i,
  /\baulas?\s+([\d,\s&e]+)/i,
  /\bhorarios?\s+([\d,\s&e]+)/i,
  /\b(P\d[\s,]*(?:P?\d[\s,]*)*)/i,
];

const PERIOD_RANGE_PATTERN = /\bperiods?\s*(\d{1,2})\s*(?:to|-)\s*(\d{1,2})/i;
const AULA_RANGE_PATTERN = /\baulas?\s*(\d{1,2})\s*(?:a|-)\s*(\d{1,2})/i;
const BARE_NUMBERS_PATTERN = /\b((?:\d{1,2})(?:\s*[,&]\s*\d{1,2})*)\s*$/;

const ORDINAL_PERIOD_MAP: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\bfirst\s+period\b/gi, replacement: "period 1" },
  { pattern: /\b1st\s+period\b/gi, replacement: "period 1" },
  { pattern: /\bsecond\s+period\b/gi, replacement: "period 2" },
  { pattern: /\b2nd\s+period\b/gi, replacement: "period 2" },
  { pattern: /\bthird\s+period\b/gi, replacement: "period 3" },
  { pattern: /\b3rd\s+period\b/gi, replacement: "period 3" },
  { pattern: /\bfourth\s+period\b/gi, replacement: "period 4" },
  { pattern: /\b4th\s+period\b/gi, replacement: "period 4" },
  { pattern: /\bfifth\s+period\b/gi, replacement: "period 5" },
  { pattern: /\b5th\s+period\b/gi, replacement: "period 5" },
  { pattern: /\bsixth\s+period\b/gi, replacement: "period 6" },
  { pattern: /\b6th\s+period\b/gi, replacement: "period 6" },
  { pattern: /\bseventh\s+period\b/gi, replacement: "period 7" },
  { pattern: /\b7th\s+period\b/gi, replacement: "period 7" },
  { pattern: /\beighth\s+period\b/gi, replacement: "period 8" },
  { pattern: /\b8th\s+period\b/gi, replacement: "period 8" },
  { pattern: /\bninth\s+period\b/gi, replacement: "period 9" },
  { pattern: /\b9th\s+period\b/gi, replacement: "period 9" },
  { pattern: /\btenth\s+period\b/gi, replacement: "period 10" },
  { pattern: /\b10th\s+period\b/gi, replacement: "period 10" },
  { pattern: /\beleventh\s+period\b/gi, replacement: "period 11" },
  { pattern: /\b11th\s+period\b/gi, replacement: "period 11" },
  { pattern: /\btwelfth\s+period\b/gi, replacement: "period 12" },
  { pattern: /\b12th\s+period\b/gi, replacement: "period 12" },
  { pattern: /\bthirteenth\s+period\b/gi, replacement: "period 13" },
  { pattern: /\b13th\s+period\b/gi, replacement: "period 13" },
  { pattern: /\bfourteenth\s+period\b/gi, replacement: "period 14" },
  { pattern: /\b14th\s+period\b/gi, replacement: "period 14" },
  { pattern: /\bfifteenth\s+period\b/gi, replacement: "period 15" },
  { pattern: /\b15th\s+period\b/gi, replacement: "period 15" },
  { pattern: /\bsixteenth\s+period\b/gi, replacement: "period 16" },
  { pattern: /\b16th\s+period\b/gi, replacement: "period 16" },
  { pattern: /\bseventeenth\s+period\b/gi, replacement: "period 17" },
  { pattern: /\b17th\s+period\b/gi, replacement: "period 17" },
];

function normalizeOrdinalPeriodPhrases(text: string): string {
  let normalized = text;
  for (const rule of ORDINAL_PERIOD_MAP) {
    normalized = normalized.replace(rule.pattern, rule.replacement);
  }
  return normalized;
}

function parseNumberList(raw: string): number[] {
  return raw
    .replace(/P/gi, "")
    .split(/[,\s&]+|and|e/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 24);
}

function expandRange(start: number, end: number): number[] {
  const low = Math.max(1, Math.min(start, end));
  const high = Math.min(24, Math.max(start, end));
  const result: number[] = [];
  for (let i = low; i <= high; i++) result.push(i);
  return result;
}

function extractPeriods(
  text: string
): { periods: Period[] | "all"; remaining: string } {
  for (const pattern of ALL_DAY_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return {
        periods: "all",
        remaining: text.replace(match[0], " ").trim(),
      };
    }
  }

  for (const pattern of [PERIOD_RANGE_PATTERN, AULA_RANGE_PATTERN]) {
    const match = text.match(pattern);
    if (match) {
      const periods = expandRange(Number(match[1]), Number(match[2])) as Period[];
      return { periods, remaining: text.replace(match[0], " ").trim() };
    }
  }

  for (const pattern of PERIOD_LIST_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const periods = [...new Set(parseNumberList(match[1]))].sort(
        (a, b) => a - b
      ) as Period[];
      if (periods.length > 0) {
        return { periods, remaining: text.replace(match[0], " ").trim() };
      }
    }
  }

  const bareMatch = text.match(BARE_NUMBERS_PATTERN);
  if (bareMatch) {
    const periods = [...new Set(parseNumberList(bareMatch[1]))].sort(
      (a, b) => a - b
    ) as Period[];
    if (periods.length > 0) {
      return { periods, remaining: text.replace(bareMatch[0], " ").trim() };
    }
  }

  return { periods: [], remaining: text };
}

// ─── Teacher extraction ──────────────────────────────────────────────────────

const STRIP_KEYWORDS = [
  /\b(?:teacher|teachers)\b/gi,
  /\b(?:professor[a]?|prof\.?)\b/gi,
  /\b(?:is|are|was|will\s+be)\s+(?:out|absent|away|sick|missing)\b/gi,
  /\b(?:out|absent|away|sick)\b/gi,
  /\b(?:faltou|vai\s+faltar|ausente|falta|nao\s+vem|n[aã]o\s+vem)\b/gi,
  /\b(?:report|reporting|registr(?:ar|o))\b/gi,
  /\b(?:for|on|from|de|para|no|na|em|the)\b/gi,
];

function extractTeacherName(text: string): string {
  let cleaned = text;
  for (const pattern of STRIP_KEYWORDS) {
    cleaned = cleaned.replace(pattern, " ");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

function extractSubjectHint(text: string): string | null {
  const match = text.match(/\b(?:for|subject)\s+([a-z][a-z0-9\s-]{1,40})/i);
  if (!match) return null;
  const value = match[1].trim().replace(/[?.!,;:]+$/g, "");
  return value.length > 0 ? value : null;
}

function extractExcludeTeacherQuery(text: string): string | null {
  const match = text.match(
    /\b(?:excluding|exclude|except|not)\s+([a-z][a-z\s.'-]{1,60})/i
  );
  if (!match) return null;
  const value = match[1].trim().replace(/[?.!,;:]+$/g, "");
  return value.length > 0 ? value : null;
}

function extractProfileHint(text: string): "secondary" | "elementary" | "pre_k" | null {
  if (/\bpre[\s-]?k\b|\bpreschool\b/i.test(text)) return "pre_k";
  if (/\belementary\b|\bprimary\b/i.test(text)) return "elementary";
  if (/\bsecondary\b|\bmiddle school\b|\bhigh school\b/i.test(text)) {
    return "secondary";
  }
  return null;
}

function isAvailabilityQueryText(text: string): boolean {
  const lower = text.toLowerCase();
  const hasAvailabilitySignal =
    /\b(available|free|cover|substitute|coverage)\b/i.test(text) ||
    /\bwho\s+can\b/i.test(text);

  if (!hasAvailabilitySignal) return false;

  const hasAbsenceSignal = /\b(out|absent|away|sick|faltou|ausente)\b/i.test(text);
  const looksLikeQuestion =
    /\?/.test(text) ||
    /\b(who|which|can\s+you|any)\b/i.test(text) ||
    lower.startsWith("who");

  return looksLikeQuestion || !hasAbsenceSignal;
}

// ─── Main parser ─────────────────────────────────────────────────────────────

interface ParseTelegramMessageOptions {
  semester: SemesterConfig;
  todayDate: string;
  maxOccurrences: number;
}

export function parseAbsenceMessage(
  text: string,
  options: ParseTelegramMessageOptions
): ParsedTelegramIntent | null {
  if (!text || text.trim().length === 0) return null;

  let remaining = normalizeOrdinalPeriodPhrases(text.trim());

  const dateResult = extractDate(remaining, { defaultToToday: true });
  remaining = dateResult.remaining;

  const periodResult = extractPeriods(remaining);
  remaining = periodResult.remaining;

  const teacherQuery = extractTeacherName(remaining);
  if (!teacherQuery) return null;

  const periods = periodResult.periods;
  if (Array.isArray(periods) && periods.length === 0) return null;

  const baseIntent: Omit<
    ParsedTelegramIntent,
    "occurrences" | "availabilitySlots" | "sourceParser"
  > = {
    intentType: "report_absence",
    teacherQuery,
    dateSpec: dateResult.dateSpec,
    periodSpec:
      periods === "all"
        ? { kind: "all_day" }
        : { kind: "explicit_periods", periods },
    availabilityQuery: null,
    qnaQuestion: null,
    confidence: 0.5,
    missingFields: [],
    warnings: [],
    notes: "Reported via Telegram",
  };

  return normalizeAbsenceIntent(baseIntent, {
    semester: options.semester,
    todayDate: options.todayDate,
    maxOccurrences: options.maxOccurrences,
    sourceParser: "regex",
  });
}

export function parseAvailabilityQueryMessage(
  text: string,
  options: ParseTelegramMessageOptions
): ParsedTelegramIntent | null {
  if (!text || text.trim().length === 0) return null;
  if (!isAvailabilityQueryText(text)) return null;

  let remaining = normalizeOrdinalPeriodPhrases(text.trim());
  const dateResult = extractDate(remaining, { defaultToToday: false });
  remaining = dateResult.remaining;

  const periodResult = extractPeriods(remaining);
  const periodSpec =
    periodResult.periods === "all"
      ? ({ kind: "all_day" } as const)
      : periodResult.periods.length > 0
        ? ({ kind: "explicit_periods", periods: periodResult.periods } as const)
        : null;

  const availabilityQuery = {
    dateSpec: dateResult.dateSpec,
    periodSpec,
    profileId: extractProfileHint(text),
    subjectNeeded: extractSubjectHint(text),
    excludeTeacherQuery: extractExcludeTeacherQuery(text),
  };

  const baseIntent: Omit<
    ParsedTelegramIntent,
    "occurrences" | "availabilitySlots" | "sourceParser"
  > = {
    intentType: "availability_query",
    teacherQuery: null,
    dateSpec: null,
    periodSpec: null,
    availabilityQuery,
    qnaQuestion: null,
    confidence: 0.45,
    missingFields: [],
    warnings: [],
    notes: "Availability query via Telegram",
  };

  return normalizeTelegramIntent(baseIntent, {
    semester: options.semester,
    todayDate: options.todayDate,
    maxOccurrences: options.maxOccurrences,
    sourceParser: "regex",
  });
}

export function parseTelegramMessage(
  text: string,
  options: ParseTelegramMessageOptions
): ParsedTelegramIntent | null {
  const availability = parseAvailabilityQueryMessage(text, options);
  if (availability) return availability;

  const absence = parseAbsenceMessage(text, options);
  if (absence) return absence;

  return null;
}
