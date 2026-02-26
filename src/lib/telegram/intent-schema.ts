import { z } from "zod";
import type {
  AvailabilityQuerySpec,
  DateSpec,
  ParsedTelegramIntent,
  PeriodSpec,
} from "./types";

const dayOfWeekSchema = z.enum([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
]);

const singleDateSpecSchema = z
  .object({
    kind: z.literal("single"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    relative: z.enum(["today", "tomorrow"]).optional(),
    weekday: dayOfWeekSchema.optional(),
  })
  .refine((value) => Boolean(value.date || value.relative || value.weekday), {
    message: "single dateSpec requires one of date, relative, or weekday",
  });

const dateSpecSchema = z.discriminatedUnion("kind", [
  singleDateSpecSchema,
  z.object({
    kind: z.literal("range"),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    kind: z.literal("weekday_list"),
    weekdays: z.array(dayOfWeekSchema).min(1),
    weekRef: z.enum(["current_week", "next_week"]).optional(),
  }),
  z.object({
    kind: z.literal("recurring"),
    weekdays: z.array(dayOfWeekSchema).min(1),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    intervalWeeks: z.number().int().min(1).max(8).optional(),
  }),
]);

const periodSpecSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("all_day"),
  }),
  z.object({
    kind: z.literal("explicit_periods"),
    periods: z.array(z.number().int().min(1).max(24)).min(1),
  }),
  z.object({
    kind: z.literal("time_range"),
    startTime: z.string().min(1),
    endTime: z.string().min(1),
  }),
]);

const availabilityQuerySchema = z.object({
  dateSpec: dateSpecSchema.nullable().optional(),
  periodSpec: periodSpecSchema.nullable().optional(),
  profileId: z.string().min(1).nullable().optional(),
  subjectNeeded: z.string().min(1).nullable().optional(),
  excludeTeacherQuery: z.string().min(1).nullable().optional(),
});

export const telegramIntentSchema = z.object({
  intentType: z.enum([
    "report_absence",
    "availability_query",
    "general_qna",
    "unknown",
  ]),
  teacherQuery: z.string().min(1).nullable().default(null),
  dateSpec: dateSpecSchema.nullable().default(null),
  periodSpec: periodSpecSchema.nullable().default(null),
  availabilityQuery: availabilityQuerySchema.nullable().default(null),
  qnaQuestion: z.string().min(1).nullable().default(null),
  notes: z.string().optional().default(""),
  confidence: z.number().min(0).max(1).default(0.5),
  missingFields: z
    .array(z.enum(["teacher", "date", "periods", "question", "profile"]))
    .default([]),
  warnings: z.array(z.string()).default([]),
});

export type TelegramIntentSchema = z.infer<typeof telegramIntentSchema>;

export function parseTelegramIntentJson(raw: unknown): Omit<
  ParsedTelegramIntent,
  "occurrences" | "availabilitySlots" | "sourceParser"
> {
  const parsed = telegramIntentSchema.parse(raw);
  return {
    intentType: parsed.intentType,
    teacherQuery: parsed.teacherQuery,
    dateSpec: parsed.dateSpec as DateSpec | null,
    periodSpec: parsed.periodSpec as PeriodSpec | null,
    availabilityQuery:
      (parsed.availabilityQuery as AvailabilityQuerySpec | null) ?? null,
    qnaQuestion: parsed.qnaQuestion,
    confidence: parsed.confidence,
    missingFields: parsed.missingFields,
    warnings: parsed.warnings,
    notes: parsed.notes,
  };
}
