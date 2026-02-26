import {
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
  parseISO,
  isSameWeek,
  isWithinInterval,
  getDay,
} from "date-fns";
import type { DayOfWeek, SemesterConfig } from "@/types";

const DAY_INDEX_MAP: Record<number, DayOfWeek> = {
  1: "monday",
  2: "tuesday",
  3: "wednesday",
  4: "thursday",
  5: "friday",
};

export function getDayOfWeek(dateStr: string): DayOfWeek | null {
  const dayIndex = getDay(parseISO(dateStr));
  return DAY_INDEX_MAP[dayIndex] || null;
}

export function getWeekDates(dateStr: string): string[] {
  const date = parseISO(dateStr);
  const start = startOfWeek(date, { weekStartsOn: 1 });
  const end = endOfWeek(date, { weekStartsOn: 1 });
  return eachDayOfInterval({ start, end })
    .slice(0, 5) // Mon-Fri only
    .map((d) => format(d, "yyyy-MM-dd"));
}

export function isSameSchoolWeek(date1: string, date2: string): boolean {
  return isSameWeek(parseISO(date1), parseISO(date2), { weekStartsOn: 1 });
}

export function isSchoolDay(dateStr: string, semester: SemesterConfig): boolean {
  const date = parseISO(dateStr);
  const dayOfWeek = getDayOfWeek(dateStr);
  if (!dayOfWeek) return false;
  if (!semester.daysOfWeek.includes(dayOfWeek)) return false;
  if (semester.holidays.includes(dateStr)) return false;
  return isWithinInterval(date, {
    start: parseISO(semester.startDate),
    end: parseISO(semester.endDate),
  });
}

export function formatDate(dateStr: string): string {
  return format(parseISO(dateStr), "EEEE, MMMM d, yyyy");
}

export function formatDateShort(dateStr: string): string {
  return format(parseISO(dateStr), "MMM d");
}

export function today(): string {
  return format(new Date(), "yyyy-MM-dd");
}

function dateInTimeZone(date: Date, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error(`Failed to format date in timezone ${timeZone}`);
  }

  return `${year}-${month}-${day}`;
}

export function getSchoolTimeZone(): string {
  const configured = process.env.SCHOOL_TIMEZONE?.trim();
  return configured || "America/Sao_Paulo";
}

export function todayInSchoolTimezone(): string {
  return dateInTimeZone(new Date(), getSchoolTimeZone());
}

export function tomorrowInSchoolTimezone(): string {
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return dateInTimeZone(tomorrow, getSchoolTimeZone());
}
