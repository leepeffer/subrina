import { addDays, format, parseISO } from "date-fns";
import { isSameSchoolWeek, todayInSchoolTimezone } from "@/lib/dates";
import type { Absence, Assignment, Period } from "@/types";

function uniqueSortedPeriods(periods: Period[]): Period[] {
  return [...new Set(periods)].sort((a, b) => a - b) as Period[];
}

export function formatPeriodList(periods: Period[]): string {
  const normalized = uniqueSortedPeriods(periods);
  if (normalized.length === 0) return "Periods TBD";
  if (normalized.length === 1) return `Period ${normalized[0]}`;
  return `Periods ${normalized.join(", ")}`;
}

interface BuildSubstituteInviteMessageParams {
  absence: Pick<
    Absence,
    "teacherName" | "date" | "subjectNeeded" | "className" | "room" | "notes"
  >;
  assignment: Pick<Assignment, "subTeacherName" | "periods">;
  referenceDate?: string;
}

function formatCoverageDatePhrase(date: string, referenceDate?: string): string {
  const today = referenceDate ?? todayInSchoolTimezone();
  const tomorrow = format(addDays(parseISO(today), 1), "yyyy-MM-dd");
  const formattedShort = format(parseISO(date), "EEEE, MMMM d");
  const formattedLong = format(parseISO(date), "EEEE, MMMM d, yyyy");

  if (date === today) return `today, ${formattedShort}`;
  if (date === tomorrow) return `tomorrow, ${formattedShort}`;
  if (isSameSchoolWeek(date, today)) return `this week on ${formattedShort}`;
  return `on ${formattedLong}`;
}

export function buildSubstituteInviteMessage(
  params: BuildSubstituteInviteMessageParams
): string {
  const room = params.absence.room?.trim() ? params.absence.room.trim() : "TBD";
  const notes = params.absence.notes.trim();
  const noteLine = notes ? `Notes: ${notes}` : null;

  const lines = [
    `Hi ${params.assignment.subTeacherName},`,
    "",
    `Are you available to cover ${params.absence.subjectNeeded} for ${params.absence.teacherName} ${formatCoverageDatePhrase(params.absence.date, params.referenceDate)} during ${formatPeriodList(params.assignment.periods)}?`,
    "",
    `Class: ${params.absence.className}`,
    `Room: ${room}`,
    ...(noteLine ? [noteLine] : []),
    "",
    "Please reply YES or NO. If you can cover only some periods, please list which period(s).",
    "",
    "Thank you.",
  ];

  return lines.join("\n");
}
