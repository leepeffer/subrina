import { addDays, format, isAfter, isValid, parseISO } from "date-fns";
import { getDayOfWeek, isSchoolDay } from "@/lib/dates";
import type { SemesterConfig, Teacher } from "@/types";

type TeacherLite = Pick<Teacher, "id" | "name">;

export function filterTeachersByPrefix(
  teachers: TeacherLite[],
  query: string
): TeacherLite[] {
  const normalizedQuery = query.trim().toLowerCase();
  const sorted = [...teachers].sort((a, b) => a.name.localeCompare(b.name));

  if (!normalizedQuery) return sorted;

  return sorted.filter((teacher) =>
    teacher.name.trim().toLowerCase().startsWith(normalizedQuery)
  );
}

export function expandSchoolDatesInRange(
  startDate: string,
  endDate: string,
  semester: SemesterConfig | null
): string[] {
  const parsedStart = parseISO(startDate);
  const parsedEnd = parseISO(endDate);

  if (!isValid(parsedStart) || !isValid(parsedEnd)) return [];

  let start = parsedStart;
  let end = parsedEnd;
  if (isAfter(start, end)) {
    start = parsedEnd;
    end = parsedStart;
  }

  const results: string[] = [];
  for (let cursor = start; !isAfter(cursor, end); cursor = addDays(cursor, 1)) {
    const dateStr = format(cursor, "yyyy-MM-dd");
    const include = semester
      ? isSchoolDay(dateStr, semester)
      : getDayOfWeek(dateStr) !== null;

    if (include) {
      results.push(dateStr);
    }
  }

  return results;
}

function parseTimeToMinutes(value: string): number | null {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/\./g, ":")
    .replace(/h/g, ":")
    .replace(/\s+/g, "");

  const match = normalized.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  const ampm = match[3];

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

function formatMinutesAsCompact(value: number): string {
  const hours24 = Math.floor(value / 60);
  const minutes = value % 60;
  const ampm = hours24 >= 12 ? "pm" : "am";
  const hours12 = hours24 % 12 || 12;
  if (minutes === 0) return `${hours12}${ampm}`;
  return `${hours12}:${minutes.toString().padStart(2, "0")}${ampm}`;
}

export function formatPeriodTimeCompact(start: string, end: string): string {
  const startMinutes = parseTimeToMinutes(start);
  const endMinutes = parseTimeToMinutes(end);

  if (startMinutes === null || endMinutes === null) {
    return `${start}-${end}`;
  }

  return `${formatMinutesAsCompact(startMinutes)}-${formatMinutesAsCompact(endMinutes)}`;
}
