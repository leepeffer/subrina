export type DayOfWeek = "monday" | "tuesday" | "wednesday" | "thursday" | "friday";
export type Period = number;
export type AbsenceStatus = "unassigned" | "assigned" | "notified" | "confirmed" | "cancelled";
export type ScheduleCoverage = "requires_sub" | "no_sub_required";
export type TeacherType =
  | "secondary_teacher"
  | "elementary_teacher"
  | "preschool_prek_teacher"
  | "teacher_assistant"
  | "ell_teacher"
  | "specials_teacher";
export type BuiltInScheduleProfileId = "secondary" | "elementary" | "pre_k";
export type ScheduleProfileId = BuiltInScheduleProfileId | (string & {});

export interface ScheduleProfile {
  id: ScheduleProfileId;
  name: string;
  periodLabels: string[];
  periodTimes: PeriodTime[];
  daysOfWeek?: DayOfWeek[];
  enabled?: boolean;
}

export interface ScheduleEntry {
  day: DayOfWeek;
  period: Period;
  className: string;
  subject?: string;
  room?: string;
  coverageRequirement?: ScheduleCoverage;
}

export interface AvailabilityPreferences {
  preferNot: { day: DayOfWeek; period: Period }[];
  preferYes: { day: DayOfWeek; period: Period }[];
}

export interface Teacher {
  id: string;
  externalTeacherId?: string;
  name: string;
  nickname: string;
  email: string;
  phone: string;
  teacherType: TeacherType;
  // Subjects this teacher cannot substitute for. Empty means can sub all.
  subjects: string[];
  // Legacy fields kept optional for migration compatibility only.
  isTeacherAssistant?: boolean;
  taCanSubFor?: string[];
  scheduleProfileId?: ScheduleProfileId;
  schedule: ScheduleEntry[];
  unresolvedSchedule?: {
    day: DayOfWeek;
    period: Period;
    className: string;
    reason: string;
  }[];
  availabilityPreferences: AvailabilityPreferences;
  maxSubsPerWeek: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  subTeacherId: string;
  subTeacherName: string;
  periods: Period[];
  status: AbsenceStatus;
  notificationMethod: ("email" | "whatsapp")[];
  notifiedAt?: string;
  confirmedAt?: string;
}

export interface CoverageWindow {
  period: Period;
  profileId: ScheduleProfileId;
  start: string;
  end: string;
}

export interface Absence {
  id: string;
  teacherId: string;
  teacherName: string;
  date: string;
  periods: Period[];
  coverageWindows?: CoverageWindow[];
  subjectNeeded: string;
  className: string;
  room?: string;
  assignments: Assignment[];
  notes: string;
  reportedAt: string;
  updatedAt: string;
}

export interface PeriodTime {
  start: string;
  end: string;
}

export interface SemesterConfig {
  name: string;
  startDate: string;
  endDate: string;
  scheduleProfiles?: ScheduleProfile[];
  defaultScheduleProfileByTeacherType?: Partial<
    Record<TeacherType, ScheduleProfileId>
  >;
  // Legacy compatibility fields mirrored from "secondary" schedule profile.
  periodsPerDay: number;
  periodLabels: string[];
  periodTimes: PeriodTime[];
  daysOfWeek: DayOfWeek[];
  holidays: string[];
  defaultMaxSubsPerWeek: number;
  notificationDefaults: {
    email: boolean;
    whatsapp: boolean;
  };
}

export interface MatchRequest {
  date: string;
  periods: Period[];
  subjectNeeded: string;
  className?: string;
  excludeTeacherId: string;
  profileId?: ScheduleProfileId;
}

export interface RankedSub {
  teacher: Teacher;
  score: number;
  weekSubCount: number;
  semesterSubCount: number;
  flags: string[];
}

export interface PeriodRankedSubs {
  period: Period;
  candidates: RankedSub[];
}

export interface AvailabilityRequest {
  date: string;
  periods: Period[];
  subjectNeeded?: string;
  excludeTeacherId?: string;
  profileId?: ScheduleProfileId;
}

export interface AvailabilityCandidate {
  teacher: Teacher;
  score: number;
  weekSubCount: number;
  semesterSubCount: number;
  flags: string[];
  subjectMatch: boolean;
}
