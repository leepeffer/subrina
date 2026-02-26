import type { DayOfWeek, Period } from "@/types";

// ─── Telegram Bot API types (subset we use) ─────────────────────────────────

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date: number;
  text?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export type InlineKeyboardMarkup = {
  inline_keyboard: InlineKeyboardButton[][];
};

// ─── Parser types ────────────────────────────────────────────────────────────

export type DateSpec =
  | {
      kind: "single";
      date?: string;
      relative?: "today" | "tomorrow";
      weekday?: DayOfWeek;
    }
  | {
      kind: "range";
      startDate: string;
      endDate: string;
    }
  | {
      kind: "weekday_list";
      weekdays: DayOfWeek[];
      weekRef?: "current_week" | "next_week";
    }
  | {
      kind: "recurring";
      weekdays: DayOfWeek[];
      startDate?: string;
      endDate?: string;
      intervalWeeks?: number;
    };

export type PeriodSpec =
  | {
      kind: "all_day";
    }
  | {
      kind: "explicit_periods";
      periods: Period[];
    }
  | {
      kind: "time_range";
      startTime: string;
      endTime: string;
    };

export interface AbsenceOccurrence {
  date: string;
  periods: Period[];
}

export type IntentSource = "ai" | "regex";

export type TelegramIntentType =
  | "report_absence"
  | "availability_query"
  | "general_qna"
  | "unknown";

export interface AvailabilityQuerySpec {
  dateSpec: DateSpec | null;
  periodSpec: PeriodSpec | null;
  profileId?: string | null;
  subjectNeeded?: string | null;
  excludeTeacherQuery?: string | null;
}

export interface ParsedTelegramIntent {
  intentType: TelegramIntentType;
  teacherQuery: string | null;
  dateSpec: DateSpec | null;
  periodSpec: PeriodSpec | null;
  occurrences: AbsenceOccurrence[];
  availabilitySlots?: AbsenceOccurrence[];
  availabilityQuery?: AvailabilityQuerySpec | null;
  qnaQuestion?: string | null;
  confidence: number;
  missingFields: string[];
  warnings: string[];
  notes?: string;
  sourceParser: IntentSource;
}

export type ParsedAbsenceIntentV2 = ParsedTelegramIntent;

export interface ParsedAbsenceIntent {
  teacherQuery: string;
  periods: Period[] | "all";
  dateHint: string | null;
}

// ─── Conversation state ─────────────────────────────────────────────────────

export type ConversationStep =
  | "idle"
  | "awaiting_teacher_pick"
  | "awaiting_subject_pick"
  | "awaiting_confirmation"
  | "awaiting_sub_pick";

export interface TeacherCandidate {
  id: string;
  name: string;
}

export interface SubCandidate {
  teacherId: string;
  teacherName: string;
  score: number;
  weekSubCount: number;
  semesterSubCount: number;
  flags: string[];
}

export interface PeriodSubCandidates {
  period: Period;
  candidates: SubCandidate[];
}

export interface PeriodAssignmentChoice {
  period: Period;
  subTeacherId: string;
  subTeacherName: string;
}

export interface ConversationState {
  step: ConversationStep;
  chatId: number;
  userId: string;
  createdAt: number;

  teacherQuery?: string;
  teacherCandidates?: TeacherCandidate[];
  teacherId?: string;
  teacherName?: string;
  date?: string;
  periods?: Period[];
  occurrences?: AbsenceOccurrence[];
  subjectNeeded?: string;
  className?: string;
  notes?: string;
  parseWarnings?: string[];
  sourceParser?: IntentSource;
  pendingConfirmationType?: "absence_upsert";
  pendingToolResultPreview?: string;
  subjectOptions?: { subject: string; className: string }[];

  absenceId?: string;
  pendingPeriods?: Period[];
  currentPeriodIndex?: number;
  periodSubCandidates?: PeriodSubCandidates[];
  assignedPeriods?: PeriodAssignmentChoice[];
  skippedPeriods?: Period[];
}

// ─── Firestore doc types ─────────────────────────────────────────────────────

export interface TelegramLinkDoc {
  telegramUserId: number;
  telegramUsername?: string;
  appUserId: string;
  linkedAt: string;
}

export interface TelegramLinkCodeDoc {
  code: string;
  appUserId: string;
  createdAt: string;
  expiresAt: string;
  used: boolean;
}
