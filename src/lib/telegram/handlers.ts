import { v4 as uuid } from "uuid";
import { sendMessage, editMessageText, answerCallbackQuery } from "./api";
import { getAppUserForTelegram, redeemLinkCode } from "./link";
import { parseTelegramMessage } from "./parser";
import {
  answerTelegramGeneralQnAWithAI,
  parseTelegramIntentWithAI,
} from "./intent-ai";
import {
  isCompleteAvailabilityIntent,
  isCompleteAbsenceIntent,
  resolveTelegramIntentWithFallback,
} from "./intent-pipeline";
import { searchTeachers } from "./fuzzy";
import {
  getConversation,
  setConversation,
  clearConversation,
  createConversation,
} from "./conversation";
import {
  getTeachers,
  getTeacher,
  getAbsence,
  addAbsence,
  updateAbsence,
  findAbsencesByTeacherAndDate,
  getSemester,
} from "@/lib/data";
import { findAvailableSubsByPeriod, findAvailableTeachers } from "@/lib/matching";
import { formatDate, getDayOfWeek, todayInSchoolTimezone } from "@/lib/dates";
import {
  buildCoverageWindowsForTeacherDate,
  filterCoverageRequiredPeriodsForTeacherDate,
  inferSubjectCandidatesFromScheduleEntries,
  isNoSubRequiredEntry,
} from "@/lib/schedule";
import { AssignmentConflictError, assignPeriodsToAbsence } from "@/lib/assignments";
import {
  getTelegramIntentAIConfig,
  getTelegramIntentAISettings,
} from "@/lib/ai/telegram-intent-config";
import type {
  Absence,
  AvailabilityCandidate,
  MatchRequest,
  Period,
} from "@/types";
import { AgentCliGateway } from "@/lib/agent/cli-gateway";
import type {
  TelegramUpdate,
  TelegramMessage,
  TelegramCallbackQuery,
  ConversationState,
  InlineKeyboardButton,
  ParsedTelegramIntent,
  PeriodAssignmentChoice,
  PeriodSubCandidates,
  SubCandidate,
  AbsenceOccurrence,
} from "./types";

const MAX_TEACHER_MATCHES = 5;
const MAX_SUB_SUGGESTIONS = 5;
const MAX_AVAILABILITY_SUGGESTIONS = 5;

interface UpsertAbsenceForOccurrenceParams {
  teacherId: string;
  teacherName: string;
  occurrence: AbsenceOccurrence;
  subjectNeeded: string;
  className: string;
  notes: string;
}

interface UpsertResult {
  absence: Absence;
  action: "created" | "updated";
}

interface UpsertDeps {
  findAbsencesByTeacherAndDate: typeof findAbsencesByTeacherAndDate;
  getTeacher: typeof getTeacher;
  getSemester: typeof getSemester;
  addAbsence: typeof addAbsence;
  updateAbsence: typeof updateAbsence;
  createId: () => string;
  nowIso: () => string;
}

const defaultUpsertDeps: UpsertDeps = {
  findAbsencesByTeacherAndDate,
  getTeacher,
  getSemester,
  addAbsence,
  updateAbsence,
  createId: () => uuid(),
  nowIso: () => new Date().toISOString(),
};

async function isGeneralAgentEnabled(): Promise<boolean> {
  const settings = await getTelegramIntentAISettings();
  return settings.generalAgentEnabled ?? false;
}

function getCliGatewayOrNull(): AgentCliGateway | null {
  try {
    return AgentCliGateway.create();
  } catch (error) {
    console.warn("[Telegram CLI Gateway] Unavailable:", error);
    return null;
  }
}

function formatAvailabilitySuggestion(
  candidate: AvailabilityCandidate
): string {
  const flags = candidate.flags.length > 0 ? ` [${candidate.flags.join(", ")}]` : "";
  const subject = candidate.subjectMatch ? " subject-match" : "";
  return `${candidate.teacher.name} (score ${candidate.score}${subject})${flags}`;
}

function formatPeriods(periods: Period[]): string {
  return periods.map((period) => `P${period}`).join(", ");
}

function getConversationOccurrences(conv: ConversationState): AbsenceOccurrence[] {
  if (conv.occurrences && conv.occurrences.length > 0) {
    return conv.occurrences;
  }
  if (conv.date && conv.periods) {
    return [{ date: conv.date, periods: conv.periods }];
  }
  return [];
}

function clarificationMessage(intent: ParsedTelegramIntent | null): string {
  if (!intent) {
    return (
      'I could not understand that message. Try:\n' +
      '"Maria is out periods 1,2,3 tomorrow"\n' +
      '"Who can cover sixth period today?"\n' +
      '"Maria absent 09:00-11:10 2026-03-02"\n' +
      '"Maria absent all day every Monday until 2026-04-30"'
    );
  }

  if (intent.intentType === "availability_query") {
    const missing = new Set(intent.missingFields);
    if (missing.has("date")) {
      return "Which date should I check availability for? Example: today, tomorrow, or YYYY-MM-DD.";
    }
    if (missing.has("periods")) {
      return "Which period(s) should I check? Example: period 6 or periods 2,3.";
    }
    if (missing.has("profile")) {
      return "Which schedule should I use for those periods: secondary, elementary, or pre_k?";
    }
    return "Please rephrase your availability question with date and period(s).";
  }

  if (intent.intentType === "general_qna") {
    if (intent.missingFields.includes("question")) {
      return "What would you like to ask?";
    }
    return "I can answer that. Please ask your question in one sentence.";
  }

  const missing = new Set(intent.missingFields);
  if (!intent.teacherQuery) missing.add("teacher");
  if (intent.occurrences.length === 0) missing.add("date");

  if (missing.has("teacher")) {
    return "Which teacher is absent? Include at least part of the teacher name.";
  }
  if (missing.has("date")) {
    return "I need a valid school date or range. Try YYYY-MM-DD, 'tomorrow', or 'from YYYY-MM-DD to YYYY-MM-DD'.";
  }
  if (missing.has("periods")) {
    return "I need periods or a time range. Example: periods 2,3 or 09:00-11:10.";
  }
  if (intent.warnings.length > 0) {
    return `I need one clarification: ${intent.warnings[0]}`;
  }

  return "Please rephrase the absence with teacher, date, and periods/time range.";
}

export function mergePeriods(existing: Period[], incoming: Period[]): Period[] {
  return [...new Set([...existing, ...incoming])]
    .sort((a, b) => a - b) as Period[];
}

function mergeNotes(existing: string, incoming: string): string {
  const entries = [existing.trim(), incoming.trim()].filter(Boolean);
  return [...new Set(entries)].join(" | ");
}

export async function upsertAbsenceForOccurrence(
  params: UpsertAbsenceForOccurrenceParams,
  deps: UpsertDeps = defaultUpsertDeps
): Promise<UpsertResult> {
  const teacher = await deps.getTeacher(params.teacherId);
  if (!teacher) {
    throw new Error(`Teacher not found: ${params.teacherId}`);
  }
  const semester = await deps.getSemester();

  const coverageRequiredPeriods = filterCoverageRequiredPeriodsForTeacherDate({
    teacher,
    semester,
    date: params.occurrence.date,
    periods: params.occurrence.periods,
  });
  if (coverageRequiredPeriods.length === 0) {
    throw new Error("Selected periods do not require substitute coverage.");
  }

  const existing = await deps.findAbsencesByTeacherAndDate(
    params.teacherId,
    params.occurrence.date
  );
  const now = deps.nowIso();

  if (existing.length > 0) {
    const target = existing[0];
    const mergedPeriods = mergePeriods(target.periods, coverageRequiredPeriods);
    const coverageWindows = buildCoverageWindowsForTeacherDate({
      teacher,
      semester,
      periods: mergedPeriods,
    });
    const updated = await deps.updateAbsence(target.id, {
      periods: mergedPeriods,
      coverageWindows,
      subjectNeeded: params.subjectNeeded,
      className: params.className,
      notes: mergeNotes(target.notes, params.notes),
      updatedAt: now,
    });

    if (!updated) {
      throw new Error(`Failed to update absence ${target.id}`);
    }

    return { absence: updated, action: "updated" };
  }

  const absence: Absence = {
    id: deps.createId(),
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    date: params.occurrence.date,
    periods: coverageRequiredPeriods,
    coverageWindows: buildCoverageWindowsForTeacherDate({
      teacher,
      semester,
      periods: coverageRequiredPeriods,
    }),
    subjectNeeded: params.subjectNeeded,
    className: params.className,
    assignments: [],
    notes: params.notes,
    reportedAt: now,
    updatedAt: now,
  };

  await deps.addAbsence(absence);
  return { absence, action: "created" };
}

interface MultiDateSuggestionEntry {
  date: string;
  periods: Period[];
  action: "created" | "updated";
  suggestions: string[];
}

export function buildMultiDateSuggestionDigest(
  teacherName: string,
  subjectNeeded: string,
  results: MultiDateSuggestionEntry[],
  totalProcessed: number
): string {
  const lines: string[] = [];
  const createdCount = results.filter((item) => item.action === "created").length;
  const updatedCount = results.filter((item) => item.action === "updated").length;

  lines.push(
    `Processed ${totalProcessed} absence date(s) for ${teacherName} (${createdCount} created, ${updatedCount} updated).`,
    `Subject: ${subjectNeeded}`,
    "",
    "Substitute suggestions:"
  );
  if (results.length < totalProcessed) {
    lines.push(`Showing first ${results.length} date(s).`);
  }

  for (const result of results) {
    lines.push(
      `- ${formatDate(result.date)} [${formatPeriods(result.periods)}] (${result.action})`
    );
    if (result.suggestions.length === 0) {
      lines.push("  No available substitutes.");
    } else {
      lines.push(`  ${result.suggestions.join("; ")}`);
    }
  }

  return lines.join("\n");
}

async function resolveIntent(
  text: string
): Promise<ParsedTelegramIntent | null> {
  const semester = await getSemester();
  const aiConfig = await getTelegramIntentAIConfig();

  return resolveTelegramIntentWithFallback({
    minConfidence: aiConfig.minConfidence,
    parseAI: () =>
      parseTelegramIntentWithAI({
        text,
        semester,
      }),
    parseRegex: () =>
      parseTelegramMessage(text, {
        semester,
        todayDate: todayInSchoolTimezone(),
        maxOccurrences: aiConfig.maxOccurrences,
      }),
    onLog: (message) => console.log(message),
  });
}

// ─── Entry point ─────────────────────────────────────────────────────────────

export async function handleTelegramUpdate(
  update: TelegramUpdate
): Promise<void> {
  try {
    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return;
    }

    if (update.message?.text) {
      await handleTextMessage(update.message);
      return;
    }
  } catch (err) {
    console.error("Telegram handler error:", err);
    const chatId =
      update.message?.chat.id ?? update.callback_query?.message?.chat.id;
    if (chatId) {
      await sendMessage(chatId, "Something went wrong. Please try again.");
    }
  }
}

// ─── Text message handling ───────────────────────────────────────────────────

async function resolveExcludeTeacherId(
  excludeTeacherQuery: string | null | undefined
): Promise<string | undefined> {
  if (!excludeTeacherQuery?.trim()) return undefined;
  const teachers = await getTeachers();
  const matches = searchTeachers(teachers, excludeTeacherQuery.trim());
  return matches[0]?.teacher.id;
}

async function handleAvailabilityQueryIntent(
  chatId: number,
  parsed: ParsedTelegramIntent
): Promise<void> {
  if (!isCompleteAvailabilityIntent(parsed)) {
    await sendMessage(chatId, clarificationMessage(parsed));
    return;
  }

  const slots = parsed.availabilitySlots ?? [];
  const subjectNeeded = parsed.availabilityQuery?.subjectNeeded ?? undefined;
  const profileId = parsed.availabilityQuery?.profileId ?? undefined;
  const excludeTeacherId = await resolveExcludeTeacherId(
    parsed.availabilityQuery?.excludeTeacherQuery
  );
  if (!excludeTeacherId && !profileId) {
    await sendMessage(
      chatId,
      "Periods are different across schedules. Which profile should I use: secondary, elementary, or pre_k?"
    );
    return;
  }
  const useGeneralAgent = await isGeneralAgentEnabled();
  const cliGateway = useGeneralAgent ? getCliGatewayOrNull() : null;

  const lines: string[] = [];
  const visibleSlots = slots.slice(0, 10);
  for (const slot of visibleSlots) {
    let candidates: AvailabilityCandidate[] = [];
    if (cliGateway) {
      const cliCandidates = cliGateway.availabilityList({
        date: slot.date,
        periods: slot.periods,
        ...(profileId ? { profile: profileId } : {}),
        ...(subjectNeeded ? { subject: subjectNeeded } : {}),
        ...(excludeTeacherId ? { excludeTeacherId } : {}),
      });
      candidates = cliCandidates as AvailabilityCandidate[];
    } else {
      try {
        candidates = await findAvailableTeachers({
          date: slot.date,
          periods: slot.periods,
          ...(profileId ? { profileId } : {}),
          ...(subjectNeeded ? { subjectNeeded } : {}),
          ...(excludeTeacherId ? { excludeTeacherId } : {}),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to check availability.";
        if (message.toLowerCase().includes("ambiguous across schedules")) {
          await sendMessage(
            chatId,
            "I need the schedule profile for those periods: secondary, elementary, or pre_k."
          );
          return;
        }
        throw error;
      }
    }

    lines.push(`${formatDate(slot.date)} (${formatPeriods(slot.periods)})`);
    if (candidates.length === 0) {
      lines.push("No available teachers found.");
      lines.push("");
      continue;
    }

    candidates.slice(0, MAX_AVAILABILITY_SUGGESTIONS).forEach((candidate, index) => {
      lines.push(`${index + 1}. ${formatAvailabilitySuggestion(candidate)}`);
    });
    lines.push("");
  }

  if (slots.length > visibleSlots.length) {
    lines.push(`+${slots.length - visibleSlots.length} more date(s) not shown.`);
  }

  const header = subjectNeeded
    ? `Availability candidates (subject: ${subjectNeeded})`
    : "Availability candidates";

  await sendMessage(
    chatId,
    `${header}\n\n${lines.join("\n").trim() || "No availability results."}`
  );
}

async function handleGeneralQnAIntent(
  chatId: number,
  parsed: ParsedTelegramIntent
): Promise<void> {
  const question = parsed.qnaQuestion?.trim();
  if (!question) {
    await sendMessage(chatId, clarificationMessage(parsed));
    return;
  }

  const answer = await answerTelegramGeneralQnAWithAI({
    question,
    maxChars: 900,
  });

  if (!answer) {
    await sendMessage(
      chatId,
      "I couldn't answer that right now. I can still help with absences and coverage questions."
    );
    return;
  }

  await sendMessage(chatId, answer);
}

async function startAbsenceReportFlow(
  chatId: number,
  appUserId: string,
  parsed: ParsedTelegramIntent
): Promise<void> {
  if (!isCompleteAbsenceIntent(parsed)) {
    await sendMessage(chatId, clarificationMessage(parsed));
    return;
  }

  const teacherQuery = parsed.teacherQuery!;

  const teachers = await getTeachers();
  const matches = searchTeachers(teachers, teacherQuery);

  if (matches.length === 0) {
    await sendMessage(
      chatId,
      `No teacher found matching "${teacherQuery}". Try the full name.`
    );
    return;
  }

  const conv = await createConversation(chatId, appUserId);
  conv.teacherQuery = teacherQuery;
  conv.occurrences = parsed.occurrences;
  conv.date = parsed.occurrences[0]?.date;
  conv.periods = parsed.occurrences[0]?.periods;
  conv.notes = parsed.notes?.trim() || "Reported via Telegram";
  conv.sourceParser = parsed.sourceParser;
  conv.parseWarnings = parsed.warnings;
  conv.pendingConfirmationType = "absence_upsert";

  if (matches.length === 1) {
    conv.teacherId = matches[0].teacher.id;
    conv.teacherName = matches[0].teacher.name;
    await setConversation(conv);
    await resolveScheduleAndConfirm(conv);
    return;
  }

  const candidates = matches.slice(0, MAX_TEACHER_MATCHES);
  conv.teacherCandidates = candidates.map((match) => ({
    id: match.teacher.id,
    name: match.teacher.name,
  }));
  conv.step = "awaiting_teacher_pick";
  await setConversation(conv);

  const keyboard = candidates.map((match, index) => [
    { text: match.teacher.name, callback_data: `t|${index}` },
  ]);
  keyboard.push([{ text: "Cancel", callback_data: "x" }]);

  await sendMessage(
    chatId,
    `Multiple teachers match "${teacherQuery}". Which one?`,
    {
      replyMarkup: { inline_keyboard: keyboard },
    }
  );
}

async function handleTextMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat.id;
  const text = message.text?.trim() ?? "";
  const telegramUserId = message.from?.id;

  if (!telegramUserId) return;

  if (text.startsWith("/")) {
    await handleCommand(chatId, telegramUserId, text, message.from?.username);
    return;
  }

  const appUserId = await getAppUserForTelegram(telegramUserId);
  if (!appUserId) {
    await sendMessage(
      chatId,
      "Your Telegram account is not linked. Go to Settings in the app and generate a link code, then send /link CODE here."
    );
    return;
  }

  const existing = await getConversation(chatId);
  if (existing && existing.step !== "idle") {
    await sendMessage(
      chatId,
      "You have an active request. Use the buttons above to continue, or send /cancel to start over."
    );
    return;
  }

  const parsed = await resolveIntent(text);
  if (!parsed) {
    await sendMessage(chatId, clarificationMessage(parsed));
    return;
  }

  const generalAgentEnabled = await isGeneralAgentEnabled();

  if (parsed.intentType === "availability_query") {
    if (!generalAgentEnabled) {
      await sendMessage(
        chatId,
        "Availability questions are not enabled yet. Ask an absence report or enable Telegram General Agent in Settings."
      );
      return;
    }
    await handleAvailabilityQueryIntent(chatId, parsed);
    return;
  }

  if (parsed.intentType === "general_qna") {
    if (!generalAgentEnabled) {
      await sendMessage(
        chatId,
        "General Q&A mode is not enabled yet. I can still help with absence reports."
      );
      return;
    }
    await handleGeneralQnAIntent(chatId, parsed);
    return;
  }

  if (parsed.intentType !== "report_absence") {
    await sendMessage(chatId, clarificationMessage(parsed));
    return;
  }

  await startAbsenceReportFlow(chatId, appUserId, parsed);
}

// ─── Command handling ────────────────────────────────────────────────────────

async function handleCommand(
  chatId: number,
  telegramUserId: number,
  text: string,
  username?: string
): Promise<void> {
  const parts = text.split(/\s+/);
  const command = parts[0].toLowerCase().replace(/@\w+$/, "");

  if (command === "/start") {
    await sendMessage(
      chatId,
      "Welcome to Sub-Bot! I help you report teacher absences, check coverage availability, and answer school ops questions.\n\nFirst, link your account: go to Settings in the app, generate a link code, and send /link CODE here.\n\nExamples:\n\"Maria is out periods 1,2,3 tomorrow\"\n\"Who can cover sixth period today?\"\n\"Maria absent all day every Monday until 2026-04-30\""
    );
    return;
  }

  if (command === "/help") {
    await sendMessage(
      chatId,
      "How to report an absence:\n- \"Maria is out periods 1,2,3\"\n- \"Maria absent 09:00-11:10 tomorrow\"\n- \"Maria periods 2-4 from 2026-03-02 to 2026-03-06\"\n- \"Maria absent all day every Monday until 2026-04-30\"\n\nAvailability queries:\n- \"Who can cover sixth period today?\"\n- \"Who is available periods 2,3 on Monday?\"\n\nCommands:\n/link CODE - Link your Telegram to the app\n/unlink - Unlink your account\n/cancel - Cancel current request\n/help - Show this message"
    );
    return;
  }

  if (command === "/cancel") {
    await clearConversation(chatId);
    await sendMessage(chatId, "Cancelled. Send a new message to start over.");
    return;
  }

  if (command === "/link") {
    const code = parts[1]?.trim();
    if (!code) {
      await sendMessage(
        chatId,
        "Usage: /link CODE\n\nGet a code from Settings in the app."
      );
      return;
    }

    const result = await redeemLinkCode(code, telegramUserId, username);
    const messages: Record<string, string> = {
      linked: "Account linked! You can now report absences.",
      invalid: "Invalid code. Check the code and try again.",
      expired: "That code has expired. Generate a new one from Settings.",
      used: "That code has already been used. Generate a new one from Settings.",
    };
    await sendMessage(chatId, messages[result]);
    return;
  }

  if (command === "/unlink") {
    const { unlinkTelegram } = await import("./link");
    const appUserId = await getAppUserForTelegram(telegramUserId);
    if (!appUserId) {
      await sendMessage(chatId, "Your account is not linked.");
      return;
    }
    await unlinkTelegram(appUserId);
    await clearConversation(chatId);
    await sendMessage(chatId, "Account unlinked.");
    return;
  }

  await sendMessage(chatId, "Unknown command. Send /help for available commands.");
}

// ─── Callback handling ──────────────────────────────────────────────────────

async function handleCallback(query: TelegramCallbackQuery): Promise<void> {
  const chatId = query.message?.chat.id;
  const messageId = query.message?.message_id;
  const data = query.data ?? "";

  if (!chatId || !messageId) {
    await answerCallbackQuery(query.id);
    return;
  }

  const conv = await getConversation(chatId);
  if (!conv) {
    await answerCallbackQuery(query.id, "Session expired. Send a new message.");
    await editMessageText(
      chatId,
      messageId,
      "Session expired. Send a new message to start over."
    );
    return;
  }

  await answerCallbackQuery(query.id);

  if (data === "x") {
    await clearConversation(chatId);
    await editMessageText(chatId, messageId, "Cancelled.");
    return;
  }

  if (data.startsWith("t|") && conv.step === "awaiting_teacher_pick") {
    const idx = parseInt(data.slice(2), 10);
    const candidate = conv.teacherCandidates?.[idx];
    if (!candidate) {
      await editMessageText(chatId, messageId, "Invalid selection. Send a new message.");
      await clearConversation(chatId);
      return;
    }

    conv.teacherId = candidate.id;
    conv.teacherName = candidate.name;
    await setConversation(conv);

    await editMessageText(chatId, messageId, `Selected: ${candidate.name}`);
    await resolveScheduleAndConfirm(conv);
    return;
  }

  if (data.startsWith("s|") && conv.step === "awaiting_subject_pick") {
    const idx = parseInt(data.slice(2), 10);
    const option = conv.subjectOptions?.[idx];
    if (!option) {
      await editMessageText(chatId, messageId, "Invalid selection. Send a new message.");
      await clearConversation(chatId);
      return;
    }

    conv.subjectNeeded = option.subject;
    conv.className = option.className;
    await setConversation(conv);

    await editMessageText(chatId, messageId, `Subject: ${option.subject}`);
    await showConfirmation(conv);
    return;
  }

  if (data === "c" && conv.step === "awaiting_confirmation") {
    await editMessageText(chatId, messageId, "Creating absence...");
    await createAbsenceAndSuggestSubs(conv);
    return;
  }

  if (data.startsWith("a|") && conv.step === "awaiting_sub_pick") {
    const [, periodRaw, idxRaw] = data.split("|");
    const period = Number.parseInt(periodRaw ?? "", 10);
    const idx = Number.parseInt(idxRaw ?? "", 10);
    const currentPeriod = conv.pendingPeriods?.[conv.currentPeriodIndex ?? 0];
    const candidates = conv.periodSubCandidates?.find(
      (entry) => entry.period === currentPeriod
    )?.candidates;
    const sub = Number.isInteger(idx) ? candidates?.[idx] : undefined;

    if (
      !sub ||
      !conv.absenceId ||
      !currentPeriod ||
      !Number.isInteger(period) ||
      period !== currentPeriod
    ) {
      await editMessageText(chatId, messageId, "Invalid selection. Send a new message.");
      await clearConversation(chatId);
      return;
    }

    await handlePeriodAssignmentChoice(conv, sub, currentPeriod, chatId, messageId);
    return;
  }

  if ((data.startsWith("k|") || data === "k") && conv.step === "awaiting_sub_pick") {
    const [, periodRaw] = data.split("|");
    const currentPeriod = conv.pendingPeriods?.[conv.currentPeriodIndex ?? 0];
    const period =
      data === "k" && currentPeriod
        ? currentPeriod
        : Number.parseInt(periodRaw ?? "", 10);

    if (!currentPeriod || !Number.isInteger(period) || period !== currentPeriod) {
      await editMessageText(chatId, messageId, "Invalid selection. Send a new message.");
      await clearConversation(chatId);
      return;
    }

    await handlePeriodSkip(conv, currentPeriod, chatId, messageId);
    return;
  }
}

// ─── Schedule resolution ────────────────────────────────────────────────────

async function resolveScheduleAndConfirm(conv: ConversationState): Promise<void> {
  if (!conv.teacherId) return;

  const occurrences = getConversationOccurrences(conv);
  if (occurrences.length === 0) {
    await sendMessage(conv.chatId, "Missing date/periods. Please start over.");
    await clearConversation(conv.chatId);
    return;
  }

  const teacher = await getTeacher(conv.teacherId);
  if (!teacher) {
    await sendMessage(conv.chatId, "Teacher not found. Please try again.");
    await clearConversation(conv.chatId);
    return;
  }

  const primaryOccurrence = occurrences[0];
  const primaryPeriods = primaryOccurrence.periods;

  const dayOfWeek = getDayOfWeek(primaryOccurrence.date);
  if (!dayOfWeek) {
    await sendMessage(conv.chatId, "Invalid date.");
    await clearConversation(conv.chatId);
    return;
  }

  const scheduleDay = teacher.schedule.filter(
    (entry) =>
      entry.day === dayOfWeek &&
      primaryPeriods.includes(entry.period as Period) &&
      !isNoSubRequiredEntry(entry)
  );

  const subjects = inferSubjectCandidatesFromScheduleEntries(scheduleDay);

  if (subjects.length === 0) {
    conv.subjectNeeded = "General";
    conv.className = scheduleDay[0]?.className ?? "TBD";
  } else if (subjects.length === 1) {
    conv.subjectNeeded = subjects[0];
    conv.className = scheduleDay[0]?.className ?? "TBD";
  } else {
    const options = subjects.map((subject) => ({
      subject,
      className: scheduleDay[0]?.className ?? "TBD",
    }));

    conv.subjectOptions = options;
    conv.step = "awaiting_subject_pick";
    await setConversation(conv);

    const keyboard: InlineKeyboardButton[][] = options.map((option, index) => [
      { text: option.subject, callback_data: `s|${index}` },
    ]);
    keyboard.push([{ text: "Cancel", callback_data: "x" }]);

    await sendMessage(conv.chatId, `${teacher.name} has multiple possible subjects for these periods. Which subject needs a sub?`, {
      replyMarkup: { inline_keyboard: keyboard },
    });
    return;
  }

  await setConversation(conv);
  await showConfirmation(conv);
}

// ─── Confirmation ────────────────────────────────────────────────────────────

async function showConfirmation(conv: ConversationState): Promise<void> {
  conv.step = "awaiting_confirmation";
  await setConversation(conv);

  const occurrences = getConversationOccurrences(conv);
  if (occurrences.length === 0) {
    await sendMessage(conv.chatId, "Missing date/periods. Please start over.");
    await clearConversation(conv.chatId);
    return;
  }

  const lines: string[] = [];
  lines.push("Absence Report:");
  lines.push(`Teacher: ${conv.teacherName}`);
  lines.push(`Subject: ${conv.subjectNeeded}`);
  lines.push(`Class: ${conv.className}`);

  if (occurrences.length === 1) {
    lines.push(`Date: ${formatDate(occurrences[0].date)}`);
    lines.push(`Periods: ${formatPeriods(occurrences[0].periods)}`);
  } else {
    lines.push(`Dates: ${occurrences.length}`);
    const preview = occurrences.slice(0, 8);
    for (const occurrence of preview) {
      lines.push(
        `- ${formatDate(occurrence.date)} (${formatPeriods(occurrence.periods)})`
      );
    }
    if (occurrences.length > preview.length) {
      lines.push(`- +${occurrences.length - preview.length} more date(s)`);
    }
  }

  if (conv.sourceParser) {
    lines.push(`Parser: ${conv.sourceParser}`);
  }
  if (conv.parseWarnings && conv.parseWarnings.length > 0) {
    lines.push(`Note: ${conv.parseWarnings[0]}`);
  }

  await sendMessage(conv.chatId, lines.join("\n"), {
    replyMarkup: {
      inline_keyboard: [
        [
          { text: "Confirm", callback_data: "c" },
          { text: "Cancel", callback_data: "x" },
        ],
      ],
    },
  });
}

// ─── Absence creation + matching ─────────────────────────────────────────────

interface UpsertOutcome {
  action: "created" | "updated";
  absenceId: string;
  periods: Period[];
}

async function upsertOccurrenceWithPreferredGateway(params: {
  cliGateway: AgentCliGateway | null;
  teacherId: string;
  teacherName: string;
  occurrence: AbsenceOccurrence;
  subjectNeeded: string;
  className: string;
  notes: string;
}): Promise<UpsertOutcome> {
  if (params.cliGateway) {
    const result = params.cliGateway.absencesUpsert({
      teacherId: params.teacherId,
      date: params.occurrence.date,
      periods: params.occurrence.periods,
      subject: params.subjectNeeded,
      className: params.className,
      notes: params.notes,
    });
    return {
      action: result.action,
      absenceId: result.absence.id,
      periods: result.absence.periods as Period[],
    };
  }

  const upsert = await upsertAbsenceForOccurrence({
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    occurrence: params.occurrence,
    subjectNeeded: params.subjectNeeded,
    className: params.className,
    notes: params.notes,
  });
  return {
    action: upsert.action,
    absenceId: upsert.absence.id,
    periods: upsert.absence.periods,
  };
}

async function rankSubCandidatesByPeriodWithPreferredGateway(params: {
  cliGateway: AgentCliGateway | null;
  date: string;
  periods: Period[];
  subjectNeeded: string;
  excludeTeacherId: string;
  className: string;
}): Promise<PeriodSubCandidates[]> {
  if (params.cliGateway) {
    const grouped = params.cliGateway.matchingRun({
      date: params.date,
      periods: params.periods,
      subject: params.subjectNeeded,
      excludeTeacherId: params.excludeTeacherId,
      className: params.className,
    });
    return grouped.periods.map((entry) => ({
      period: entry.period,
      candidates: entry.candidates.map((candidate) => ({
        teacherId: candidate.teacher.id,
        teacherName: candidate.teacher.name,
        score: candidate.score,
        weekSubCount: candidate.weekSubCount,
        semesterSubCount: candidate.semesterSubCount,
        flags: candidate.flags,
      })),
    }));
  }

  const matchRequest: MatchRequest = {
    date: params.date,
    periods: params.periods,
    subjectNeeded: params.subjectNeeded,
    excludeTeacherId: params.excludeTeacherId,
  };
  const grouped = await findAvailableSubsByPeriod(matchRequest);
  return grouped.map((entry) => ({
    period: entry.period,
    candidates: entry.candidates.map((candidate) => ({
      teacherId: candidate.teacher.id,
      teacherName: candidate.teacher.name,
      score: candidate.score,
      weekSubCount: candidate.weekSubCount,
      semesterSubCount: candidate.semesterSubCount,
      flags: candidate.flags,
    })),
  }));
}

function buildPeriodSuggestionSummary(
  periodMatches: PeriodSubCandidates[]
): string[] {
  const suggestions: string[] = [];
  for (const periodMatch of periodMatches) {
    const top = periodMatch.candidates[0];
    if (!top) continue;
    suggestions.push(
      `P${periodMatch.period}: ${top.teacherName} (score ${top.score})`
    );
    if (suggestions.length >= 3) {
      break;
    }
  }
  return suggestions;
}

function addSkippedPeriod(
  skippedPeriods: Period[] | undefined,
  period: Period
): Period[] {
  return [...new Set([...(skippedPeriods ?? []), period])].sort(
    (a, b) => a - b
  ) as Period[];
}

function addAssignedPeriod(
  assignedPeriods: PeriodAssignmentChoice[] | undefined,
  assignment: PeriodAssignmentChoice
): PeriodAssignmentChoice[] {
  const next = (assignedPeriods ?? []).filter(
    (item) => item.period !== assignment.period
  );
  next.push(assignment);
  return next.sort((a, b) => a.period - b.period);
}

async function completePerPeriodAssignmentFlow(
  conv: ConversationState
): Promise<void> {
  const assigned = conv.assignedPeriods ?? [];
  const skippedSet = new Set(conv.skippedPeriods ?? []);
  const pending = conv.pendingPeriods ?? [];
  const assignedSet = new Set(assigned.map((item) => item.period));

  for (const period of pending) {
    if (!assignedSet.has(period)) {
      skippedSet.add(period);
    }
  }

  const skipped = [...skippedSet].sort((a, b) => a - b) as Period[];
  const lines: string[] = [];
  lines.push(`Absence recorded for ${conv.teacherName}.`);

  if (assigned.length > 0) {
    lines.push("", "Assigned substitutes:");
    for (const entry of assigned) {
      lines.push(`- P${entry.period}: ${entry.subTeacherName}`);
    }
  } else {
    lines.push("", "No substitutes assigned.");
  }

  if (skipped.length > 0) {
    lines.push("", `Still unassigned: ${skipped.map((period) => `P${period}`).join(", ")}`);
  }

  await clearConversation(conv.chatId);
  await sendMessage(conv.chatId, lines.join("\n"));
}

async function promptNextPeriodAssignment(
  conv: ConversationState
): Promise<void> {
  const pendingPeriods = conv.pendingPeriods ?? [];
  let index = conv.currentPeriodIndex ?? 0;

  while (index < pendingPeriods.length) {
    const period = pendingPeriods[index];
    const candidates =
      conv.periodSubCandidates?.find((entry) => entry.period === period)?.candidates ?? [];
    const visibleCandidates = candidates.slice(0, MAX_SUB_SUGGESTIONS);

    if (visibleCandidates.length === 0) {
      conv.skippedPeriods = addSkippedPeriod(conv.skippedPeriods, period);
      conv.currentPeriodIndex = index + 1;
      await setConversation(conv);
      await sendMessage(
        conv.chatId,
        `No available substitutes for P${period}. Skipping this period.`
      );
      index += 1;
      continue;
    }

    conv.currentPeriodIndex = index;
    conv.step = "awaiting_sub_pick";
    await setConversation(conv);

    const lines: string[] = [];
    lines.push(`Choose a substitute for P${period}:`);
    visibleCandidates.forEach((candidate, candidateIndex) => {
      const flagText =
        candidate.flags.length > 0 ? ` [${candidate.flags.join(", ")}]` : "";
      lines.push(
        `${candidateIndex + 1}. ${candidate.teacherName} (score ${candidate.score}, week ${candidate.weekSubCount})${flagText}`
      );
    });

    const keyboard: InlineKeyboardButton[][] = [];
    for (let candidateIndex = 0; candidateIndex < visibleCandidates.length; candidateIndex += 2) {
      const row: InlineKeyboardButton[] = [
        {
          text: visibleCandidates[candidateIndex].teacherName,
          callback_data: `a|${period}|${candidateIndex}`,
        },
      ];
      if (visibleCandidates[candidateIndex + 1]) {
        row.push({
          text: visibleCandidates[candidateIndex + 1].teacherName,
          callback_data: `a|${period}|${candidateIndex + 1}`,
        });
      }
      keyboard.push(row);
    }
    keyboard.push([{ text: `Skip P${period}`, callback_data: `k|${period}` }]);

    await sendMessage(conv.chatId, lines.join("\n"), {
      replyMarkup: { inline_keyboard: keyboard },
    });
    return;
  }

  await completePerPeriodAssignmentFlow(conv);
}

async function refreshCurrentPeriodCandidates(
  conv: ConversationState,
  period: Period
): Promise<void> {
  if (!conv.teacherId || !conv.date || !conv.subjectNeeded || !conv.className) {
    return;
  }

  const useGeneralAgent = await isGeneralAgentEnabled();
  const cliGateway = useGeneralAgent ? getCliGatewayOrNull() : null;
  const refreshed = await rankSubCandidatesByPeriodWithPreferredGateway({
    cliGateway,
    date: conv.date,
    periods: [period],
    subjectNeeded: conv.subjectNeeded,
    excludeTeacherId: conv.teacherId,
    className: conv.className,
  });

  const refreshedEntry =
    refreshed[0] ??
    ({
      period,
      candidates: [],
    } satisfies PeriodSubCandidates);

  const remaining = (conv.periodSubCandidates ?? []).filter(
    (entry) => entry.period !== period
  );
  conv.periodSubCandidates = [...remaining, refreshedEntry].sort(
    (a, b) => a.period - b.period
  );
  await setConversation(conv);
}

async function assignSubstituteForPeriod(params: {
  conv: ConversationState;
  sub: SubCandidate;
  period: Period;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const useGeneralAgent = await isGeneralAgentEnabled();
  const cliGateway = useGeneralAgent ? getCliGatewayOrNull() : null;

  if (!params.conv.absenceId) {
    return { ok: false, error: "Missing absence id for assignment." };
  }

  if (cliGateway) {
    try {
      cliGateway.absencesAssign({
        absenceId: params.conv.absenceId,
        subTeacherId: params.sub.teacherId,
        periods: [params.period],
      });
      return { ok: true };
    } catch (error) {
      console.warn("[Telegram CLI Gateway] Assignment failed, falling back:", error);
    }
  }

  const existingAbsence = await getAbsence(params.conv.absenceId);
  if (!existingAbsence) {
    return { ok: false, error: "The absence no longer exists." };
  }

  const subTeacher = await getTeacher(params.sub.teacherId);
  if (!subTeacher) {
    return { ok: false, error: "Substitute teacher not found." };
  }

  try {
    const assignmentResult = await assignPeriodsToAbsence({
      absence: existingAbsence,
      subTeacher,
      requestedPeriods: [params.period],
      notificationMethod: [],
    });

    const updatedAbsence = await updateAbsence(params.conv.absenceId, {
      assignments: assignmentResult.assignments,
    });
    if (!updatedAbsence) {
      return { ok: false, error: "The absence was modified. Please try again." };
    }
  } catch (error) {
    if (error instanceof AssignmentConflictError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "Failed to assign substitute." };
  }

  return { ok: true };
}

async function handlePeriodAssignmentChoice(
  conv: ConversationState,
  sub: SubCandidate,
  period: Period,
  chatId: number,
  messageId: number
): Promise<void> {
  const result = await assignSubstituteForPeriod({ conv, sub, period });
  if (result.ok) {
    conv.assignedPeriods = addAssignedPeriod(conv.assignedPeriods, {
      period,
      subTeacherId: sub.teacherId,
      subTeacherName: sub.teacherName,
    });
    conv.currentPeriodIndex = (conv.currentPeriodIndex ?? 0) + 1;
    await setConversation(conv);
    await editMessageText(chatId, messageId, `Assigned ${sub.teacherName} to P${period}.`);
    await promptNextPeriodAssignment(conv);
    return;
  }

  await editMessageText(
    chatId,
    messageId,
    `Could not assign ${sub.teacherName} to P${period}: ${result.error}`
  );
  try {
    await refreshCurrentPeriodCandidates(conv, period);
  } catch (error) {
    console.warn("[Telegram] Failed to refresh period candidates:", error);
  }
  await promptNextPeriodAssignment(conv);
}

async function handlePeriodSkip(
  conv: ConversationState,
  period: Period,
  chatId: number,
  messageId: number
): Promise<void> {
  conv.skippedPeriods = addSkippedPeriod(conv.skippedPeriods, period);
  conv.currentPeriodIndex = (conv.currentPeriodIndex ?? 0) + 1;
  await setConversation(conv);
  await editMessageText(chatId, messageId, `Skipped P${period}.`);
  await promptNextPeriodAssignment(conv);
}

async function createAbsenceAndSuggestSubs(
  conv: ConversationState
): Promise<void> {
  const occurrences = getConversationOccurrences(conv);
  if (
    !conv.teacherId ||
    !conv.subjectNeeded ||
    !conv.className ||
    occurrences.length === 0
  ) {
    await sendMessage(conv.chatId, "Missing data. Please start over.");
    await clearConversation(conv.chatId);
    return;
  }

  const teacher = await getTeacher(conv.teacherId);
  if (!teacher) {
    await sendMessage(conv.chatId, "Teacher not found.");
    await clearConversation(conv.chatId);
    return;
  }

  const useGeneralAgent = await isGeneralAgentEnabled();
  const cliGateway = useGeneralAgent ? getCliGatewayOrNull() : null;
  const notes = conv.notes || "Reported via Telegram";

  try {
    if (occurrences.length > 1) {
      const digestEntries: MultiDateSuggestionEntry[] = [];

      for (const occurrence of occurrences) {
        const upsert = await upsertOccurrenceWithPreferredGateway({
          cliGateway,
          teacherId: conv.teacherId,
          teacherName: teacher.name,
          occurrence,
          subjectNeeded: conv.subjectNeeded,
          className: conv.className,
          notes,
        });

        const periodMatches = await rankSubCandidatesByPeriodWithPreferredGateway({
          cliGateway,
          date: occurrence.date,
          periods: upsert.periods,
          subjectNeeded: conv.subjectNeeded,
          excludeTeacherId: conv.teacherId,
          className: conv.className,
        });
        const top = buildPeriodSuggestionSummary(periodMatches);

        digestEntries.push({
          date: occurrence.date,
          periods: upsert.periods,
          action: upsert.action,
          suggestions: top,
        });
      }

      await clearConversation(conv.chatId);

      const digest = buildMultiDateSuggestionDigest(
        teacher.name,
        conv.subjectNeeded,
        digestEntries.slice(0, 10),
        occurrences.length
      );

      await sendMessage(conv.chatId, digest);
      return;
    }

    const occurrence = occurrences[0];
    const upsert = await upsertOccurrenceWithPreferredGateway({
      cliGateway,
      teacherId: conv.teacherId,
      teacherName: teacher.name,
      occurrence,
      subjectNeeded: conv.subjectNeeded,
      className: conv.className,
      notes,
    });
    conv.absenceId = upsert.absenceId;
    conv.date = occurrence.date;
    conv.periods = upsert.periods;
    conv.assignedPeriods = [];
    conv.skippedPeriods = [];

    const periodMatches = await rankSubCandidatesByPeriodWithPreferredGateway({
      cliGateway,
      date: occurrence.date,
      periods: upsert.periods,
      subjectNeeded: conv.subjectNeeded,
      excludeTeacherId: conv.teacherId,
      className: conv.className,
    });

    const periodSubCandidates = periodMatches
      .map((periodMatch) => ({
        period: periodMatch.period,
        candidates: periodMatch.candidates.slice(0, MAX_SUB_SUGGESTIONS),
      }))
      .sort((a, b) => a.period - b.period);

    if (periodSubCandidates.every((entry) => entry.candidates.length === 0)) {
      await clearConversation(conv.chatId);
      await sendMessage(
        conv.chatId,
        `Absence ${upsert.action} for ${teacher.name}.\n\nNo available substitutes found for ${conv.subjectNeeded} during these periods.`
      );
      return;
    }

    conv.periodSubCandidates = periodSubCandidates;
    conv.pendingPeriods = periodSubCandidates.map((entry) => entry.period);
    conv.currentPeriodIndex = 0;
    conv.step = "awaiting_sub_pick";
    await setConversation(conv);

    await sendMessage(
      conv.chatId,
      `Absence ${upsert.action} for ${teacher.name}. Let's assign substitutes period by period.`
    );
    await promptNextPeriodAssignment(conv);
  } catch (error) {
    await clearConversation(conv.chatId);
    const message =
      error instanceof Error &&
      error.message.toLowerCase().includes("do not require substitute coverage")
        ? "Selected periods are marked as no-sub-required, so no substitute coverage was created."
        : `Failed to create absence: ${error instanceof Error ? error.message : "Unknown error"}`;
    await sendMessage(conv.chatId, message);
  }
}
