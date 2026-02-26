import { v4 as uuid } from "uuid";
import { AgentCliGateway } from "@/lib/agent/cli-gateway";
import { createUserApiToken, revokeUserApiToken } from "@/lib/api-tokens";
import {
  getTeacher,
  getTeachers,
  getSemester,
} from "@/lib/data";
import {
  formatDate,
  getDayOfWeek,
} from "@/lib/dates";
import {
  inferSubjectCandidatesFromScheduleEntries,
  isNoSubRequiredEntry,
} from "@/lib/schedule";
import {
  parseTelegramIntentWithAI,
  streamTelegramGeneralQnAWithAI,
} from "@/lib/telegram/intent-ai";
import {
  isCompleteAbsenceIntent,
  isCompleteAvailabilityIntent,
} from "@/lib/telegram/intent-pipeline";
import { searchTeachers } from "@/lib/telegram/fuzzy";
import type { Period } from "@/types";
import type {
  AbsenceOccurrence,
  ParsedTelegramIntent,
} from "@/lib/telegram/types";
import {
  appendSubrinaChatMessages,
  getSubrinaChatThreadState,
} from "./chat-store";
import type {
  ChatMessage,
  ChatMessageKind,
  ChatSubCandidate,
  ChatThreadState,
  ChatTurnRequest,
  ChatUiAction,
  PendingAction,
  PendingChooseSubjectAction,
  PendingConfirmAbsenceAction,
} from "./chat-types";

const MAX_TEACHER_MATCHES = 5;
const MAX_SUB_SUGGESTIONS = 5;
const MAX_AVAILABILITY_SUGGESTIONS = 5;

interface ProcessTurnOptions {
  userId: string;
  retentionDays: number;
  turn: ChatTurnRequest;
  onQnaToken?: (token: string) => void;
}

export interface ProcessTurnResult {
  thread: ChatThreadState;
  assistantMessage: ChatMessage;
}

function nowIso(): string {
  return new Date().toISOString();
}

function formatPeriods(periods: Period[]): string {
  return periods.map((period) => `P${period}`).join(", ");
}

function makeMessage(params: {
  role: "user" | "assistant" | "system";
  content: string;
  kind: ChatMessageKind;
  actions?: ChatUiAction[];
  meta?: Record<string, unknown>;
}): ChatMessage {
  return {
    id: uuid(),
    role: params.role,
    content: params.content,
    kind: params.kind,
    actions: params.actions ?? [],
    createdAt: nowIso(),
    ...(params.meta ? { meta: params.meta } : {}),
  };
}

function makeAssistantMessage(params: {
  content: string;
  kind?: ChatMessageKind;
  actions?: ChatUiAction[];
  meta?: Record<string, unknown>;
}): ChatMessage {
  return makeMessage({
    role: "assistant",
    content: params.content,
    kind: params.kind ?? "text",
    actions: params.actions ?? [],
    meta: params.meta,
  });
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
      return "Which schedule profile should I use for those periods: secondary, elementary, or pre_k?";
    }
    return "Please rephrase your availability question with date and period(s).";
  }

  if (intent.intentType === "general_qna") {
    if (intent.missingFields.includes("question")) {
      return "What would you like to ask?";
    }
    return "Please ask your question in one sentence.";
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

  return "Please rephrase with teacher, date, and periods/time range.";
}

function createGatewayOrMessage(): {
  gateway: AgentCliGateway | null;
  errorMessage?: ChatMessage;
  cleanup: () => Promise<void>;
} {
  try {
    return {
      gateway: AgentCliGateway.create(),
      cleanup: async () => undefined,
    };
  } catch (error) {
    return {
      gateway: null,
      errorMessage: makeAssistantMessage({
        content:
          "Operational tool access is not configured. Set SUBRINA_AGENT_API_TOKEN (or TELEGRAM_AGENT_API_TOKEN) on the server to enable writes and availability tools.",
        kind: "error",
        meta: {
          reason: error instanceof Error ? error.message : String(error),
        },
      }),
      cleanup: async () => undefined,
    };
  }
}

async function createGatewayForUser(userId: string): Promise<{
  gateway: AgentCliGateway | null;
  errorMessage?: ChatMessage;
  cleanup: () => Promise<void>;
}> {
  const direct = createGatewayOrMessage();
  if (direct.gateway) {
    return direct;
  }

  const reason = String(direct.errorMessage?.meta?.reason ?? "");
  const missingEnvToken =
    reason.includes("Missing CLI agent token") ||
    reason.includes("SUBRINA_AGENT_API_TOKEN") ||
    reason.includes("TELEGRAM_AGENT_API_TOKEN");

  if (!missingEnvToken) {
    return direct;
  }

  try {
    const created = await createUserApiToken(
      userId,
      "Subrina Chat Ephemeral Token"
    );
    const gateway = AgentCliGateway.createWithToken(created.token);
    return {
      gateway,
      cleanup: async () => {
        await revokeUserApiToken(userId, created.summary.id);
      },
    };
  } catch (error) {
    return {
      gateway: null,
      errorMessage: makeAssistantMessage({
        content:
          "Operational tool access failed. Could not create a temporary CLI token for this session.",
        kind: "error",
        meta: {
          reason: error instanceof Error ? error.message : String(error),
        },
      }),
      cleanup: async () => undefined,
    };
  }
}

async function resolveIntent(text: string): Promise<ParsedTelegramIntent | null> {
  const semester = await getSemester();
  const parsed = await parseTelegramIntentWithAI({
    text,
    semester,
    throwOnError: true,
  });
  if (!parsed) {
    throw new Error(
      "Telegram intent AI returned no result and regex fallback is disabled for in-app chat."
    );
  }
  return parsed;
}

function buildAbsenceConfirmationMessage(
  payload: PendingConfirmAbsenceAction
): ChatMessage {
  const lines: string[] = [];
  lines.push("Please confirm this absence update:");
  lines.push(`Teacher: ${payload.teacherName}`);
  lines.push(`Subject: ${payload.subjectNeeded}`);
  lines.push(`Class: ${payload.className}`);

  if (payload.occurrences.length === 1) {
    lines.push(`Date: ${formatDate(payload.occurrences[0].date)}`);
    lines.push(`Periods: ${formatPeriods(payload.occurrences[0].periods)}`);
  } else {
    lines.push(`Dates: ${payload.occurrences.length}`);
    payload.occurrences.slice(0, 8).forEach((occurrence) => {
      lines.push(
        `- ${formatDate(occurrence.date)} (${formatPeriods(occurrence.periods)})`
      );
    });
    if (payload.occurrences.length > 8) {
      lines.push(`- +${payload.occurrences.length - 8} more date(s)`);
    }
  }

  if (payload.sourceParser) {
    lines.push(`Parser: ${payload.sourceParser}`);
  }
  if (payload.parseWarnings && payload.parseWarnings.length > 0) {
    lines.push(`Note: ${payload.parseWarnings[0]}`);
  }

  return makeAssistantMessage({
    content: lines.join("\n"),
    kind: "confirmation",
    actions: [
      { type: "confirm_absence", label: "Confirm", style: "primary" },
      { type: "cancel_pending", label: "Cancel", style: "danger" },
    ],
  });
}

async function resolveSubjectStep(params: {
  teacherId: string;
  teacherName: string;
  occurrences: AbsenceOccurrence[];
  notes: string;
  sourceParser?: "ai" | "regex";
  parseWarnings?: string[];
}): Promise<{ pendingAction: PendingAction | null; assistant: ChatMessage }> {
  const teacher = await getTeacher(params.teacherId);
  if (!teacher) {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: "Teacher not found. Please try again.",
        kind: "error",
      }),
    };
  }

  const primaryOccurrence = params.occurrences[0];
  const dayOfWeek = getDayOfWeek(primaryOccurrence.date);
  const scheduleDay = dayOfWeek
    ? teacher.schedule.filter(
        (entry) =>
          entry.day === dayOfWeek &&
          primaryOccurrence.periods.includes(entry.period as Period) &&
          !isNoSubRequiredEntry(entry)
      )
    : [];

  const subjects = inferSubjectCandidatesFromScheduleEntries(scheduleDay);
  if (subjects.length <= 1) {
    const subjectNeeded = subjects[0] ?? "General";
    const className = scheduleDay[0]?.className ?? "TBD";
    const pendingAction: PendingConfirmAbsenceAction = {
      kind: "confirm_absence",
      teacherId: params.teacherId,
      teacherName: params.teacherName,
      occurrences: params.occurrences,
      subjectNeeded,
      className,
      notes: params.notes,
      sourceParser: params.sourceParser,
      parseWarnings: params.parseWarnings,
    };
    return {
      pendingAction,
      assistant: buildAbsenceConfirmationMessage(pendingAction),
    };
  }

  const options = subjects.map((subject) => ({
    subject,
    className: scheduleDay[0]?.className ?? "TBD",
  }));

  const pendingAction: PendingChooseSubjectAction = {
    kind: "choose_subject",
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    occurrences: params.occurrences,
    notes: params.notes,
    options,
    sourceParser: params.sourceParser,
    parseWarnings: params.parseWarnings,
  };

  const assistant = makeAssistantMessage({
    content: `${params.teacherName} has multiple possible subjects for these periods. Choose one:`,
    kind: "choices",
    actions: [
      ...options.map((option) => ({
        type: "select_subject" as const,
        label: option.subject,
        value: option.subject,
      })),
      { type: "cancel_pending" as const, label: "Cancel", style: "danger" },
    ],
  });

  return { pendingAction, assistant };
}

async function resolveAbsenceIntent(intent: ParsedTelegramIntent): Promise<{
  pendingAction: PendingAction | null;
  assistant: ChatMessage;
}> {
  if (!isCompleteAbsenceIntent(intent)) {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: clarificationMessage(intent),
        kind: "error",
      }),
    };
  }

  const teachers = await getTeachers();
  const teacherQuery = intent.teacherQuery?.trim() ?? "";
  const matches = searchTeachers(teachers, teacherQuery);

  if (matches.length === 0) {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: `No teacher found matching "${teacherQuery}". Try the full name.`,
        kind: "error",
      }),
    };
  }

  if (matches.length > 1) {
    const candidates = matches.slice(0, MAX_TEACHER_MATCHES).map((match) => ({
      id: match.teacher.id,
      name: match.teacher.name,
    }));
    const pendingAction: PendingAction = {
      kind: "choose_teacher",
      teacherQuery,
      candidates,
      occurrences: intent.occurrences,
      notes: intent.notes?.trim() || "Reported via Subrina chat",
      sourceParser: intent.sourceParser,
      parseWarnings: intent.warnings,
    };
    return {
      pendingAction,
      assistant: makeAssistantMessage({
        content: `Multiple teachers match "${teacherQuery}". Select one:`,
        kind: "choices",
        actions: [
          ...candidates.map((candidate) => ({
            type: "select_teacher" as const,
            label: candidate.name,
            value: candidate.id,
          })),
          { type: "cancel_pending", label: "Cancel", style: "danger" },
        ],
      }),
    };
  }

  return resolveSubjectStep({
    teacherId: matches[0].teacher.id,
    teacherName: matches[0].teacher.name,
    occurrences: intent.occurrences,
    notes: intent.notes?.trim() || "Reported via Subrina chat",
    sourceParser: intent.sourceParser,
    parseWarnings: intent.warnings,
  });
}

async function resolveExcludeTeacherId(
  excludeTeacherQuery: string | null | undefined
): Promise<string | undefined> {
  if (!excludeTeacherQuery?.trim()) return undefined;
  const teachers = await getTeachers();
  const matches = searchTeachers(teachers, excludeTeacherQuery.trim());
  return matches[0]?.teacher.id;
}

async function resolveAvailabilityIntent(
  intent: ParsedTelegramIntent,
  userId: string
): Promise<{
  pendingAction: PendingAction | null;
  assistant: ChatMessage;
}> {
  if (!isCompleteAvailabilityIntent(intent)) {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: clarificationMessage(intent),
        kind: "error",
      }),
    };
  }

  const { gateway, errorMessage, cleanup } = await createGatewayForUser(userId);
  if (!gateway) {
    return { pendingAction: null, assistant: errorMessage! };
  }

  try {
    const slots = intent.availabilitySlots ?? [];
    const subjectNeeded = intent.availabilityQuery?.subjectNeeded ?? undefined;
    const profileId = intent.availabilityQuery?.profileId ?? undefined;
    const excludeTeacherId = await resolveExcludeTeacherId(
      intent.availabilityQuery?.excludeTeacherQuery
    );
    if (!excludeTeacherId && !profileId) {
      return {
        pendingAction: null,
        assistant: makeAssistantMessage({
          content:
            "Periods differ by schedule. Which profile should I use: secondary, elementary, or pre_k?",
          kind: "error",
        }),
      };
    }

    const lines: string[] = [];
    const visibleSlots = slots.slice(0, 10);
    for (const slot of visibleSlots) {
      const candidates = gateway.availabilityList({
        date: slot.date,
        periods: slot.periods,
        ...(profileId ? { profile: profileId } : {}),
        ...(subjectNeeded ? { subject: subjectNeeded } : {}),
        ...(excludeTeacherId ? { excludeTeacherId } : {}),
      });

      lines.push(`${formatDate(slot.date)} (${formatPeriods(slot.periods)})`);
      if (candidates.length === 0) {
        lines.push("No available teachers found.");
        lines.push("");
        continue;
      }

      candidates
        .slice(0, MAX_AVAILABILITY_SUGGESTIONS)
        .forEach((candidate, idx) => {
          const flags = candidate.flags.length
            ? ` [${candidate.flags.join(", ")}]`
            : "";
          const subject = candidate.subjectMatch ? " subject-match" : "";
          lines.push(
            `${idx + 1}. ${candidate.teacher.name} (score ${candidate.score}${subject})${flags}`
          );
        });
      lines.push("");
    }

    if (slots.length > visibleSlots.length) {
      lines.push(`+${slots.length - visibleSlots.length} more date(s) not shown.`);
    }

    const header = subjectNeeded
      ? `Availability candidates (subject: ${subjectNeeded})`
      : "Availability candidates";

    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: `${header}\n\n${lines.join("\n").trim() || "No availability results."}`,
        kind: "suggestions",
      }),
    };
  } finally {
    await cleanup();
  }
}

async function resolveGeneralQnAIntent(
  intent: ParsedTelegramIntent,
  onQnaToken?: (token: string) => void
): Promise<{ pendingAction: PendingAction | null; assistant: ChatMessage }> {
  const question = intent.qnaQuestion?.trim();
  if (!question) {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: clarificationMessage(intent),
        kind: "error",
      }),
    };
  }

  const answer = await streamTelegramGeneralQnAWithAI({
    question,
    maxChars: 900,
    onToken: onQnaToken,
  });

  if (!answer) {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content:
          "I couldn't answer that right now. I can still help with absences and coverage questions.",
        kind: "error",
      }),
    };
  }

  return {
    pendingAction: null,
    assistant: makeAssistantMessage({
      content: answer,
      kind: "text",
    }),
  };
}

async function handleConfirmAbsenceAction(
  pending: PendingConfirmAbsenceAction,
  userId: string
): Promise<{ pendingAction: PendingAction | null; assistant: ChatMessage }> {
  const { gateway, errorMessage, cleanup } = await createGatewayForUser(userId);
  if (!gateway) {
    return { pendingAction: pending, assistant: errorMessage! };
  }

  try {
    if (pending.occurrences.length > 1) {
      const digestLines: string[] = [];
      const results: Array<{ date: string; periods: Period[]; action: string; suggestions: string[] }> =
        [];
      for (const occurrence of pending.occurrences) {
        const upsert = gateway.absencesUpsert({
          teacherId: pending.teacherId,
          date: occurrence.date,
          periods: occurrence.periods,
          subject: pending.subjectNeeded,
          className: pending.className,
          notes: pending.notes,
        });

        const ranked = gateway.matchingRun({
          date: occurrence.date,
          periods: upsert.absence.periods as Period[],
          subject: pending.subjectNeeded,
          excludeTeacherId: pending.teacherId,
          className: pending.className,
        });
        const suggestions = ranked.periods
          .flatMap((entry) => {
            const top = entry.candidates[0];
            if (!top) return [];
            return [`P${entry.period}: ${top.teacher.name} (score ${top.score})`];
          })
          .slice(0, 3);

        results.push({
          date: occurrence.date,
          periods: upsert.absence.periods as Period[],
          action: upsert.action,
          suggestions,
        });
      }

      const createdCount = results.filter((item) => item.action === "created").length;
      const updatedCount = results.filter((item) => item.action === "updated").length;
      digestLines.push(
        `Processed ${pending.occurrences.length} absence date(s) for ${pending.teacherName} (${createdCount} created, ${updatedCount} updated).`,
        `Subject: ${pending.subjectNeeded}`,
        "",
        "Substitute suggestions:"
      );
      for (const result of results.slice(0, 10)) {
        digestLines.push(
          `- ${formatDate(result.date)} [${formatPeriods(result.periods)}] (${result.action})`
        );
        if (result.suggestions.length === 0) {
          digestLines.push("  No available substitutes.");
        } else {
          digestLines.push(`  ${result.suggestions.join("; ")}`);
        }
      }
      if (results.length > 10) {
        digestLines.push(`Showing first 10 of ${results.length} date(s).`);
      }

      return {
        pendingAction: null,
        assistant: makeAssistantMessage({
          content: digestLines.join("\n"),
          kind: "suggestions",
        }),
      };
    }

    const occurrence = pending.occurrences[0];
    const upsert = gateway.absencesUpsert({
      teacherId: pending.teacherId,
      date: occurrence.date,
      periods: occurrence.periods,
      subject: pending.subjectNeeded,
      className: pending.className,
      notes: pending.notes,
    });

    const grouped = gateway.matchingRun({
      date: occurrence.date,
      periods: upsert.absence.periods as Period[],
      subject: pending.subjectNeeded,
      excludeTeacherId: pending.teacherId,
      className: pending.className,
    });

    const requiredPeriodCount = grouped.periods.length;
    const aggregated = new Map<
      string,
      {
        teacher: { id: string; name: string };
        score: number;
        coverageCount: number;
        weekSubCount: number;
        semesterSubCount: number;
        flags: Set<string>;
      }
    >();

    for (const entry of grouped.periods) {
      for (const candidate of entry.candidates) {
        const existing = aggregated.get(candidate.teacher.id);
        if (!existing) {
          aggregated.set(candidate.teacher.id, {
            teacher: candidate.teacher,
            score: candidate.score,
            coverageCount: 1,
            weekSubCount: candidate.weekSubCount,
            semesterSubCount: candidate.semesterSubCount,
            flags: new Set(candidate.flags),
          });
          continue;
        }
        existing.score += candidate.score;
        existing.coverageCount += 1;
        candidate.flags.forEach((flag) => existing.flags.add(flag));
      }
    }

    const ranked = [...aggregated.values()]
      .filter((item) => item.coverageCount === requiredPeriodCount)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_SUB_SUGGESTIONS)
      .map((item) => ({
        teacher: item.teacher,
        score: item.score,
        weekSubCount: item.weekSubCount,
        semesterSubCount: item.semesterSubCount,
        flags: [...item.flags],
      }));

    if (ranked.length === 0) {
      return {
        pendingAction: null,
        assistant: makeAssistantMessage({
          content:
            `Absence ${upsert.action} for ${pending.teacherName}.\n\n` +
            `No available substitutes found for ${pending.subjectNeeded} during these periods.`,
          kind: "suggestions",
        }),
      };
    }

    const candidates: ChatSubCandidate[] = ranked.map((item) => ({
      teacherId: item.teacher.id,
      teacherName: item.teacher.name,
      score: item.score,
      weekSubCount: item.weekSubCount,
      semesterSubCount: item.semesterSubCount,
      flags: item.flags,
    }));

    const pendingAction: PendingAction = {
      kind: "choose_substitute",
      absenceId: upsert.absence.id,
      teacherName: pending.teacherName,
      periods: upsert.absence.periods as Period[],
      candidates,
    };

    const lines = [
      `Absence ${upsert.action} for ${pending.teacherName}.`,
      "",
      "Available substitutes:",
    ];
    candidates.forEach((candidate, idx) => {
      const flags = candidate.flags.length
        ? ` [${candidate.flags.join(", ")}]`
        : "";
      lines.push(
        `${idx + 1}. ${candidate.teacherName} (score ${candidate.score}, week ${candidate.weekSubCount})${flags}`
      );
    });

    return {
      pendingAction,
      assistant: makeAssistantMessage({
        content: lines.join("\n"),
        kind: "choices",
        actions: [
          ...candidates.map((candidate) => ({
            type: "assign_substitute" as const,
            label: candidate.teacherName,
            value: candidate.teacherId,
          })),
          { type: "skip_assignment", label: "Skip assignment", style: "secondary" },
        ],
      }),
    };
  } catch (error) {
    const message =
      error instanceof Error &&
      error.message.toLowerCase().includes("do not require substitute coverage")
        ? "Selected periods are marked as no-sub-required, so no substitute coverage was created."
        : `Failed to process absence update: ${error instanceof Error ? error.message : "Unknown error"}`;
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: message,
        kind: "error",
      }),
    };
  } finally {
    await cleanup();
  }
}

async function handlePendingAction(
  pending: PendingAction,
  turn: Extract<ChatTurnRequest, { kind: "action" }>,
  userId: string
): Promise<{ pendingAction: PendingAction | null; assistant: ChatMessage }> {
  if (turn.action.type === "cancel_pending") {
    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: "Cancelled. Send a new message to continue.",
        kind: "text",
      }),
    };
  }

  if (pending.kind === "choose_teacher") {
    if (turn.action.type !== "select_teacher" || !turn.action.value) {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Please choose one of the listed teachers or cancel.",
          kind: "error",
        }),
      };
    }

    const selected = pending.candidates.find(
      (candidate) => candidate.id === turn.action.value
    );
    if (!selected) {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Invalid teacher selection. Please choose again.",
          kind: "error",
        }),
      };
    }

    return resolveSubjectStep({
      teacherId: selected.id,
      teacherName: selected.name,
      occurrences: pending.occurrences,
      notes: pending.notes,
      sourceParser: pending.sourceParser,
      parseWarnings: pending.parseWarnings,
    });
  }

  if (pending.kind === "choose_subject") {
    if (turn.action.type !== "select_subject" || !turn.action.value) {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Please choose one of the listed subjects or cancel.",
          kind: "error",
        }),
      };
    }

    const option = pending.options.find(
      (candidate) => candidate.subject === turn.action.value
    );
    if (!option) {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Invalid subject selection. Please choose again.",
          kind: "error",
        }),
      };
    }

    const confirmPending: PendingConfirmAbsenceAction = {
      kind: "confirm_absence",
      teacherId: pending.teacherId,
      teacherName: pending.teacherName,
      occurrences: pending.occurrences,
      subjectNeeded: option.subject,
      className: option.className,
      notes: pending.notes,
      sourceParser: pending.sourceParser,
      parseWarnings: pending.parseWarnings,
    };

    return {
      pendingAction: confirmPending,
      assistant: buildAbsenceConfirmationMessage(confirmPending),
    };
  }

  if (pending.kind === "confirm_absence") {
    if (turn.action.type !== "confirm_absence") {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Please confirm or cancel this absence update.",
          kind: "error",
        }),
      };
    }
    return handleConfirmAbsenceAction(pending, userId);
  }

  if (pending.kind === "choose_substitute") {
    if (turn.action.type === "skip_assignment") {
      return {
        pendingAction: null,
        assistant: makeAssistantMessage({
          content:
            "Absence recorded (no substitute assigned). You can assign one later from the absences page.",
          kind: "text",
        }),
      };
    }

    if (turn.action.type !== "assign_substitute" || !turn.action.value) {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Please choose a substitute or skip assignment.",
          kind: "error",
        }),
      };
    }

    const selected = pending.candidates.find(
      (candidate) => candidate.teacherId === turn.action.value
    );
    if (!selected) {
      return {
        pendingAction: pending,
        assistant: makeAssistantMessage({
          content: "Invalid substitute selection. Please choose again.",
          kind: "error",
        }),
      };
    }

    const { gateway, errorMessage, cleanup } = await createGatewayForUser(userId);
    if (!gateway) {
      return { pendingAction: pending, assistant: errorMessage! };
    }

    try {
      gateway.absencesAssign({
        absenceId: pending.absenceId,
        subTeacherId: selected.teacherId,
        periods: pending.periods,
      });
    } finally {
      await cleanup();
    }

    return {
      pendingAction: null,
      assistant: makeAssistantMessage({
        content: `Done! ${selected.teacherName} assigned to cover ${pending.teacherName}'s ${formatPeriods(pending.periods)}.`,
        kind: "text",
      }),
    };
  }

  return {
    pendingAction: pending,
    assistant: makeAssistantMessage({
      content: "I could not process that action. Please try again.",
      kind: "error",
    }),
  };
}

function createUserMessageFromTurn(turn: ChatTurnRequest): ChatMessage | null {
  if (turn.kind === "message") {
    return makeMessage({
      role: "user",
      content: turn.text.trim(),
      kind: "text",
    });
  }

  const actionLabel =
    turn.action.type === "confirm_absence"
      ? "Confirm"
      : turn.action.type === "cancel_pending"
        ? "Cancel"
        : turn.action.type === "skip_assignment"
          ? "Skip assignment"
          : `${turn.action.type}${turn.action.value ? `:${turn.action.value}` : ""}`;

  return makeMessage({
    role: "user",
    content: `[Action] ${actionLabel}`,
    kind: "text",
  });
}

export async function processSubrinaChatTurn(
  options: ProcessTurnOptions
): Promise<ProcessTurnResult> {
  const threadState = await getSubrinaChatThreadState(
    options.userId,
    options.retentionDays
  );
  const currentPending = threadState.thread.pendingAction;
  const userMessage = createUserMessageFromTurn(options.turn);

  let result:
    | { pendingAction: PendingAction | null; assistant: ChatMessage }
    | undefined;

  if (options.turn.kind === "action") {
    if (!currentPending) {
      result = {
        pendingAction: null,
        assistant: makeAssistantMessage({
          content: "There is no pending action to apply.",
          kind: "error",
        }),
      };
    } else {
      result = await handlePendingAction(
        currentPending,
        options.turn,
        options.userId
      );
    }
  } else {
    const text = options.turn.text.trim();
    if (!text) {
      result = {
        pendingAction: currentPending,
        assistant: makeAssistantMessage({
          content: "Please type a message.",
          kind: "error",
        }),
      };
    } else if (currentPending) {
      const lowered = text.toLowerCase();
      if (lowered === "cancel" || lowered === "/cancel") {
        result = {
          pendingAction: null,
          assistant: makeAssistantMessage({
            content: "Cancelled. Send a new message to continue.",
            kind: "text",
          }),
        };
      } else {
        result = {
          pendingAction: currentPending,
          assistant: makeAssistantMessage({
            content:
              "You have a pending action. Use the options above or type 'cancel' to start over.",
            kind: "error",
          }),
        };
      }
    } else {
      let intent: ParsedTelegramIntent | null = null;
      try {
        intent = await resolveIntent(text);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        result = {
          pendingAction: null,
          assistant: makeAssistantMessage({
            content:
              "AI intent parsing failed (no regex fallback in web chat).\n" +
              `Details: ${reason}`,
            kind: "error",
            meta: {
              errorType: "intent_ai_failure",
              reason,
            },
          }),
        };
      }

      if (intent?.intentType === "report_absence") {
        result = await resolveAbsenceIntent(intent);
      } else if (intent?.intentType === "availability_query") {
        result = await resolveAvailabilityIntent(intent, options.userId);
      } else if (intent?.intentType === "general_qna") {
        result = await resolveGeneralQnAIntent(intent, options.onQnaToken);
      } else if (!result) {
        result = {
          pendingAction: null,
          assistant: makeAssistantMessage({
            content: clarificationMessage(intent),
            kind: "error",
          }),
        };
      }
    }
  }

  const messages: ChatMessage[] = [];
  if (userMessage) messages.push(userMessage);
  messages.push(result.assistant);

  const thread = await appendSubrinaChatMessages({
    userId: options.userId,
    retentionDays: options.retentionDays,
    messages,
    pendingAction: result.pendingAction,
  });

  return {
    thread,
    assistantMessage: result.assistant,
  };
}
