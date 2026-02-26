import {
  addDays,
  differenceInCalendarWeeks,
  format,
  isAfter,
  isValid,
  parseISO,
  startOfWeek,
} from "date-fns";
import type { DayOfWeek, Period, ScheduleProfileId, SemesterConfig } from "@/types";
import { getDayOfWeek, isSchoolDay } from "@/lib/dates";
import { getScheduleProfile } from "@/lib/bell-schedules";
import type { DateSpec, ParsedTelegramIntent, PeriodSpec } from "./types";

interface NormalizeIntentOptions {
  semester: SemesterConfig;
  todayDate: string;
  maxOccurrences: number;
  sourceParser: "ai" | "regex";
}

type NormalizeInput = Omit<
  ParsedTelegramIntent,
  "occurrences" | "availabilitySlots" | "sourceParser"
>;

const WEEKDAY_INDEX: Record<DayOfWeek, number> = {
  monday: 0,
  tuesday: 1,
  wednesday: 2,
  thursday: 3,
  friday: 4,
};

function parseTimeToMinutes(value: string): number | null {
  const normalized = value.trim().toLowerCase().replace(/\./g, ":").replace("h", ":");
  const match = normalized.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  const ampm = match[3]?.toLowerCase();

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (minutes < 0 || minutes > 59) return null;

  if (ampm) {
    if (hours < 1 || hours > 12) return null;
    if (ampm === "pm" && hours < 12) hours += 12;
    if (ampm === "am" && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return hours * 60 + minutes;
}

function resolveSingleDate(
  dateSpec: Extract<DateSpec, { kind: "single" }>,
  todayDate: string
): string | null {
  if (dateSpec.date) {
    const date = parseISO(dateSpec.date);
    return isValid(date) ? dateSpec.date : null;
  }
  if (dateSpec.relative === "today") return todayDate;
  if (dateSpec.relative === "tomorrow") {
    return format(addDays(parseISO(todayDate), 1), "yyyy-MM-dd");
  }
  if (dateSpec.weekday) {
    const today = parseISO(todayDate);
    if (!isValid(today)) return null;

    for (let offset = 0; offset <= 14; offset++) {
      const cursor = addDays(today, offset);
      const date = format(cursor, "yyyy-MM-dd");
      if (getDayOfWeek(date) === dateSpec.weekday) {
        return date;
      }
    }
  }
  return null;
}

function resolveWeekdayListDates(
  dateSpec: Extract<DateSpec, { kind: "weekday_list" }>,
  todayDate: string
): string[] {
  const today = parseISO(todayDate);
  if (!isValid(today)) return [];

  const resolved: string[] = [];

  if (dateSpec.weekRef) {
    let weekStart = startOfWeek(today, { weekStartsOn: 1 });
    if (dateSpec.weekRef === "next_week") {
      weekStart = addDays(weekStart, 7);
    }

    for (const weekday of dateSpec.weekdays) {
      const dayOffset = WEEKDAY_INDEX[weekday];
      const date = addDays(weekStart, dayOffset);
      resolved.push(format(date, "yyyy-MM-dd"));
    }

    return [...new Set(resolved)];
  }

  for (const weekday of dateSpec.weekdays) {
    for (let offset = 0; offset <= 14; offset++) {
      const cursor = addDays(today, offset);
      const date = format(cursor, "yyyy-MM-dd");
      if (getDayOfWeek(date) === weekday) {
        resolved.push(date);
        break;
      }
    }
  }

  return [...new Set(resolved)].sort();
}

function resolveDates(
  dateSpec: DateSpec | null,
  options: NormalizeIntentOptions,
  warnings: string[]
): string[] {
  if (!dateSpec) return [];

  const { semester, todayDate } = options;
  const dates: string[] = [];

  if (dateSpec.kind === "single") {
    const single = resolveSingleDate(dateSpec, todayDate);
    if (single) dates.push(single);
  }

  if (dateSpec.kind === "range") {
    let start = parseISO(dateSpec.startDate);
    let end = parseISO(dateSpec.endDate);
    if (!isValid(start) || !isValid(end)) {
      warnings.push("Date range could not be parsed.");
      return [];
    }
    if (isAfter(start, end)) {
      warnings.push("Date range was reversed and has been normalized.");
      [start, end] = [end, start];
    }

    for (let cursor = start; !isAfter(cursor, end); cursor = addDays(cursor, 1)) {
      dates.push(format(cursor, "yyyy-MM-dd"));
    }
  }

  if (dateSpec.kind === "weekday_list") {
    dates.push(...resolveWeekdayListDates(dateSpec, todayDate));
  }

  if (dateSpec.kind === "recurring") {
    const startDate = dateSpec.startDate ?? todayDate;
    const endDate = dateSpec.endDate ?? semester.endDate;
    const intervalWeeks = dateSpec.intervalWeeks ?? 1;

    let start = parseISO(startDate);
    let end = parseISO(endDate);
    if (!isValid(start) || !isValid(end)) {
      warnings.push("Recurring date bounds could not be parsed.");
      return [];
    }
    if (isAfter(start, end)) {
      warnings.push("Recurring date bounds were reversed and have been normalized.");
      [start, end] = [end, start];
    }

    for (let cursor = start; !isAfter(cursor, end); cursor = addDays(cursor, 1)) {
      const date = format(cursor, "yyyy-MM-dd");
      const weekday = getDayOfWeek(date);
      if (!weekday || !dateSpec.weekdays.includes(weekday)) continue;

      const weekOffset = differenceInCalendarWeeks(cursor, start, {
        weekStartsOn: 1,
      });
      if (weekOffset % intervalWeeks === 0) {
        dates.push(date);
      }
    }
  }

  const deduped = [...new Set(dates)].sort();
  const schoolDates = deduped.filter((date) => isSchoolDay(date, semester));
  const removed = deduped.length - schoolDates.length;
  if (removed > 0) {
    warnings.push(
      `${removed} date(s) were skipped because they were outside school days or semester bounds.`
    );
  }

  return schoolDates;
}

function resolvePeriods(
  periodSpec: PeriodSpec | null,
  semester: SemesterConfig,
  warnings: string[],
  profileId?: string | null
): Period[] {
  if (!periodSpec) return [];

  const profile = profileId
    ? getScheduleProfile(semester, profileId as ScheduleProfileId)
    : null;
  const profilePeriodTimes = profile?.periodTimes ?? semester.periodTimes;
  const maxPeriods = profile
    ? Math.max(1, Math.min(24, profilePeriodTimes.length))
    : 24;

  if (periodSpec.kind === "all_day") {
    return Array.from({ length: maxPeriods }, (_, i) => i + 1) as Period[];
  }

  if (periodSpec.kind === "explicit_periods") {
    return [...new Set(periodSpec.periods)]
      .filter((period) => period >= 1 && period <= maxPeriods)
      .sort((a, b) => a - b) as Period[];
  }

  const startMinutes = parseTimeToMinutes(periodSpec.startTime);
  const endMinutes = parseTimeToMinutes(periodSpec.endTime);
  if (startMinutes === null || endMinutes === null) {
    warnings.push("Time range could not be mapped to periods.");
    return [];
  }

  let start = startMinutes;
  let end = endMinutes;
  if (start > end) {
    warnings.push("Time range bounds were reversed and have been normalized.");
    [start, end] = [end, start];
  }

  const periods: number[] = [];

  profilePeriodTimes.slice(0, maxPeriods).forEach((periodTime, index) => {
    const periodStart = parseTimeToMinutes(periodTime.start);
    const periodEnd = parseTimeToMinutes(periodTime.end);
    if (periodStart === null || periodEnd === null) return;

    const overlaps = Math.max(periodStart, start) < Math.min(periodEnd, end);
    if (overlaps) {
      periods.push(index + 1);
    }
  });

  return periods as Period[];
}

function trimWarnings(warnings: string[]): string[] {
  return [...new Set(warnings.map((value) => value.trim()).filter(Boolean))];
}

export function normalizeTelegramIntent(
  intent: NormalizeInput,
  options: NormalizeIntentOptions
): ParsedTelegramIntent {
  const warnings = [...(intent.warnings ?? [])];
  const missing = new Set(intent.missingFields ?? []);

  const availabilityDateSpec =
    intent.availabilityQuery?.dateSpec ?? intent.dateSpec ?? null;
  const availabilityPeriodSpec =
    intent.availabilityQuery?.periodSpec ?? intent.periodSpec ?? null;

  const resolvedAbsenceDates = resolveDates(intent.dateSpec, options, warnings);
  const resolvedAbsencePeriods = resolvePeriods(
    intent.periodSpec,
    options.semester,
    warnings
  );

  const resolvedAvailabilityDates = resolveDates(
    availabilityDateSpec,
    options,
    warnings
  );
  const resolvedAvailabilityPeriods = resolvePeriods(
    availabilityPeriodSpec,
    options.semester,
    warnings,
    intent.availabilityQuery?.profileId ?? null
  );

  let occurrenceDates = resolvedAbsenceDates;
  let slotDates = resolvedAvailabilityDates;

  if (occurrenceDates.length > options.maxOccurrences) {
    occurrenceDates = occurrenceDates.slice(0, options.maxOccurrences);
    warnings.push(
      `Occurrence count exceeded limit (${options.maxOccurrences}). Extra dates were skipped.`
    );
  }

  if (slotDates.length > options.maxOccurrences) {
    slotDates = slotDates.slice(0, options.maxOccurrences);
    warnings.push(
      `Occurrence count exceeded limit (${options.maxOccurrences}). Extra dates were skipped.`
    );
  }

  const occurrences =
    occurrenceDates.length > 0 && resolvedAbsencePeriods.length > 0
      ? occurrenceDates.map((date) => ({ date, periods: resolvedAbsencePeriods }))
      : [];

  const availabilitySlots =
    slotDates.length > 0 && resolvedAvailabilityPeriods.length > 0
      ? slotDates.map((date) => ({ date, periods: resolvedAvailabilityPeriods }))
      : [];

  if (intent.intentType === "report_absence") {
    if (!intent.teacherQuery?.trim()) missing.add("teacher");
    if (resolvedAbsenceDates.length === 0) missing.add("date");
    if (resolvedAbsencePeriods.length === 0) missing.add("periods");
  }

  if (intent.intentType === "availability_query") {
    if (resolvedAvailabilityDates.length === 0) missing.add("date");
    if (resolvedAvailabilityPeriods.length === 0) missing.add("periods");
    if (
      resolvedAvailabilityPeriods.length > 0 &&
      !intent.availabilityQuery?.profileId &&
      !intent.availabilityQuery?.excludeTeacherQuery
    ) {
      missing.add("profile");
    }
  }

  if (intent.intentType === "general_qna") {
    if (!intent.qnaQuestion?.trim()) missing.add("question");
  }

  return {
    intentType: intent.intentType,
    teacherQuery: intent.teacherQuery?.trim() || null,
    dateSpec: intent.dateSpec,
    periodSpec: intent.periodSpec,
    occurrences,
    availabilitySlots,
    availabilityQuery:
      intent.availabilityQuery
        ? {
            dateSpec: intent.availabilityQuery.dateSpec ?? null,
            periodSpec: intent.availabilityQuery.periodSpec ?? null,
            profileId: intent.availabilityQuery.profileId ?? null,
            subjectNeeded: intent.availabilityQuery.subjectNeeded ?? null,
            excludeTeacherQuery: intent.availabilityQuery.excludeTeacherQuery ?? null,
          }
        : null,
    qnaQuestion: intent.qnaQuestion?.trim() || null,
    confidence: intent.confidence,
    missingFields: [...missing],
    warnings: trimWarnings(warnings),
    notes: intent.notes?.trim(),
    sourceParser: options.sourceParser,
  };
}

export function normalizeAbsenceIntent(
  intent: NormalizeInput,
  options: NormalizeIntentOptions
): ParsedTelegramIntent {
  return normalizeTelegramIntent(intent, options);
}
