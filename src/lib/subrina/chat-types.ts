import type { Period } from "@/types";
import type { AbsenceOccurrence, IntentSource } from "@/lib/telegram/types";

export type ChatRole = "user" | "assistant" | "system";

export type ChatMessageKind =
  | "text"
  | "confirmation"
  | "choices"
  | "suggestions"
  | "error";

export type ChatActionType =
  | "select_teacher"
  | "select_subject"
  | "confirm_absence"
  | "cancel_pending"
  | "assign_substitute"
  | "skip_assignment";

export interface ChatUiAction {
  type: ChatActionType;
  label: string;
  value?: string;
  style?: "primary" | "secondary" | "danger";
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  kind: ChatMessageKind;
  actions: ChatUiAction[];
  createdAt: string;
  meta?: Record<string, unknown>;
}

export interface ChatTeacherCandidate {
  id: string;
  name: string;
}

export interface ChatSubjectOption {
  subject: string;
  className: string;
}

export interface ChatSubCandidate {
  teacherId: string;
  teacherName: string;
  score: number;
  weekSubCount: number;
  semesterSubCount: number;
  flags: string[];
}

interface PendingBase {
  kind:
    | "choose_teacher"
    | "choose_subject"
    | "confirm_absence"
    | "choose_substitute";
}

export interface PendingChooseTeacherAction extends PendingBase {
  kind: "choose_teacher";
  teacherQuery: string;
  candidates: ChatTeacherCandidate[];
  occurrences: AbsenceOccurrence[];
  notes: string;
  sourceParser?: IntentSource;
  parseWarnings?: string[];
}

export interface PendingChooseSubjectAction extends PendingBase {
  kind: "choose_subject";
  teacherId: string;
  teacherName: string;
  occurrences: AbsenceOccurrence[];
  notes: string;
  options: ChatSubjectOption[];
  sourceParser?: IntentSource;
  parseWarnings?: string[];
}

export interface PendingConfirmAbsenceAction extends PendingBase {
  kind: "confirm_absence";
  teacherId: string;
  teacherName: string;
  occurrences: AbsenceOccurrence[];
  subjectNeeded: string;
  className: string;
  notes: string;
  sourceParser?: IntentSource;
  parseWarnings?: string[];
}

export interface PendingChooseSubstituteAction extends PendingBase {
  kind: "choose_substitute";
  absenceId: string;
  teacherName: string;
  periods: Period[];
  candidates: ChatSubCandidate[];
}

export type PendingAction =
  | PendingChooseTeacherAction
  | PendingChooseSubjectAction
  | PendingConfirmAbsenceAction
  | PendingChooseSubstituteAction;

export interface ChatThreadState {
  userId: string;
  status: "active";
  pendingAction: PendingAction | null;
  updatedAt: string;
  expiresAt: string;
}

export type ChatTurnRequest =
  | {
      kind: "message";
      text: string;
    }
  | {
      kind: "action";
      action: {
        type: ChatActionType;
        value?: string;
      };
    };

export interface ChatTurnSseFinal {
  thread: ChatThreadState;
  assistantMessage: ChatMessage;
}
