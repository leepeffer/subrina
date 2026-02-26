import type { SemesterConfig } from "@/types";
import { loadTelegramAgentPromptFragments } from "./agent/prompt-loader";
import { normalizeSemesterConfig } from "@/lib/bell-schedules";

export const TELEGRAM_AGENT_SYSTEM_MESSAGE =
  "You are the Sub-Bot Telegram AI router. Output strict JSON only.";

export async function buildTelegramAgentIntentPrompt(options: {
  messageText: string;
  schoolTimezone: string;
  todayDate: string;
  semester: SemesterConfig;
}): Promise<string> {
  const { messageText, schoolTimezone, todayDate, semester } = options;
  const promptFragments = await loadTelegramAgentPromptFragments();
  const normalizedSemester = normalizeSemesterConfig(semester);

  const profileLines = (normalizedSemester.scheduleProfiles ?? [])
    .map((profile) => {
      const periods = profile.periodTimes
        .map((period, index) => `P${index + 1} ${period.start}-${period.end}`)
        .join(", ");
      return `${profile.id}: ${periods}`;
    })
    .join("\n");

  return [
    "## Identity",
    promptFragments.identity,
    "",
    "## Mission",
    promptFragments.mission,
    "",
    "## Skills",
    ...promptFragments.skills.map((skill, index) => `### Skill ${index + 1}\n${skill}`),
    "",
    "## Runtime Context",
    `School timezone: ${schoolTimezone}`,
    `Today in school timezone: ${todayDate}`,
    `Semester start: ${semester.startDate}`,
    `Semester end: ${semester.endDate}`,
    `School weekdays: ${normalizedSemester.daysOfWeek.join(", ")}`,
    "Schedule profiles:",
    profileLines,
    "",
    "## Task",
    "Classify the message into one intent and extract structured fields.",
    "",
    "Allowed intentType values:",
    '- "report_absence"',
    '- "availability_query"',
    '- "general_qna"',
    '- "unknown"',
    "",
    "Required JSON shape:",
    "{",
    '  "intentType": "report_absence|availability_query|general_qna|unknown",',
    '  "teacherQuery": "string|null",',
    '  "dateSpec": {"kind":"single|range|weekday_list|recurring", ...} | null,',
    '  "periodSpec": {"kind":"all_day|explicit_periods|time_range", ...} | null,',
    '  "availabilityQuery": {',
    '    "dateSpec": {"kind":"single|range|weekday_list|recurring", ...} | null,',
    '    "periodSpec": {"kind":"all_day|explicit_periods|time_range", ...} | null,',
    '    "profileId": "secondary|elementary|pre_k|null",',
    '    "subjectNeeded": "string|null",',
    '    "excludeTeacherQuery": "string|null"',
    "  } | null,",
    '  "qnaQuestion": "string|null",',
    '  "notes": "string",',
    '  "confidence": 0.0-1.0,',
    '  "missingFields": ["teacher"|"date"|"periods"|"profile"|"question"],',
    '  "warnings": ["string"]',
    "}",
    "",
    "DateSpec details:",
    '- single: {"kind":"single","date":"YYYY-MM-DD"} or {"kind":"single","relative":"today|tomorrow"} or {"kind":"single","weekday":"monday|tuesday|wednesday|thursday|friday"}',
    '- range: {"kind":"range","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"}',
    '- weekday_list: {"kind":"weekday_list","weekdays":["monday",...],"weekRef":"current_week|next_week"}',
    '- recurring: {"kind":"recurring","weekdays":["monday",...],"startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","intervalWeeks":1}',
    "",
    "PeriodSpec details:",
    '- all_day: {"kind":"all_day"}',
    '- explicit_periods: {"kind":"explicit_periods","periods":[1,2,3]}',
    '- time_range: {"kind":"time_range","startTime":"09:00","endTime":"11:10"}',
    "",
    "AvailabilityQuery profile disambiguation:",
    '- Use "profileId" for period-based availability when teacher context is missing.',
    '- profileId must be one of: secondary | elementary | pre_k',
    "",
    "Rules:",
    "- Return JSON only with no markdown.",
    "- Prefer operational intents when clearly requested.",
    "- If uncertainty exists, use missingFields and warnings instead of guessing.",
    '- Weekday phrases like "on Monday" should use {"kind":"single","weekday":"monday"} when there is only one weekday.',
    '- Weekday lists like "Monday, Wednesday, Friday next week" should use {"kind":"weekday_list","weekdays":[...],"weekRef":"next_week"}.',
    '- Phrases like "all day", "all of Monday", or "whole day" should map to {"kind":"all_day"}.',
    "",
    "Telegram message:",
    messageText,
  ].join("\n");
}

export async function buildTelegramGeneralQnAPrompt(options: {
  question: string;
  schoolTimezone: string;
  todayDate: string;
}): Promise<string> {
  const promptFragments = await loadTelegramAgentPromptFragments();
  return [
    "## Identity",
    promptFragments.identity,
    "",
    "## Mission",
    promptFragments.mission,
    "",
    "## Safety",
    "You are answering a general chat question only. Do not execute tools or claim writes happened.",
    "",
    `School timezone: ${options.schoolTimezone}`,
    `Today: ${options.todayDate}`,
    "",
    "Provide a concise answer in plain text.",
    "",
    "Question:",
    options.question,
  ].join("\n");
}
