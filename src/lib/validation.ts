import { z } from "zod";

const dayOfWeek = z.enum(["monday", "tuesday", "wednesday", "thursday", "friday"]);
const period = z.number().int().min(1).max(24);
const scheduleProfileId = z.string().trim().min(1);
const BUILT_IN_PROFILE_IDS = ["secondary", "elementary", "pre_k"] as const;

const scheduleEntry = z.object({
  day: dayOfWeek,
  period: period,
  className: z.string().min(1),
  subject: z.string().trim().min(1).optional(),
  room: z.string().optional(),
  coverageRequirement: z
    .enum(["requires_sub", "no_sub_required"])
    .default("requires_sub"),
});

const dayPeriod = z.object({
  day: dayOfWeek,
  period: period,
});

const optionalEmail = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || z.string().email().safeParse(value).success,
    { message: "Invalid email" }
  );

const teacherType = z.enum([
  "secondary_teacher",
  "elementary_teacher",
  "preschool_prek_teacher",
  "teacher_assistant",
  "ell_teacher",
  "specials_teacher",
]);

const scheduleProfileSchema = z
  .object({
    id: scheduleProfileId,
    name: z.string().trim().min(1),
    periodLabels: z.array(z.string().trim().min(1)),
    periodTimes: z.array(
      z.object({
        start: z.string().trim().min(1),
        end: z.string().trim().min(1),
      })
    ),
    daysOfWeek: z.array(dayOfWeek).optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine((profile, ctx) => {
    if (profile.periodTimes.length < 1 || profile.periodTimes.length > 24) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periodTimes"],
        message: "Each schedule profile must define between 1 and 24 periods.",
      });
    }
    if (profile.periodLabels.length !== profile.periodTimes.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periodLabels"],
        message: "periodLabels must have the same length as periodTimes.",
      });
    }
  });

export const teacherSchema = z
  .object({
    externalTeacherId: z.string().min(1).optional(),
    name: z.string().min(1, "Name is required"),
    nickname: z.string().trim().optional().default(""),
    email: optionalEmail,
    phone: z.string().trim(),
    teacherType: teacherType,
    scheduleProfileId: scheduleProfileId.optional(),
    subjects: z.array(z.string()),
    schedule: z.array(scheduleEntry),
    unresolvedSchedule: z
      .array(
        z.object({
          day: dayOfWeek,
          period,
          className: z.string().min(1),
          reason: z.string().min(1),
        })
      )
      .optional(),
    availabilityPreferences: z.object({
      preferNot: z.array(dayPeriod),
      preferYes: z.array(dayPeriod),
    }),
    maxSubsPerWeek: z.number().int().min(0).max(40),
    notes: z.string(),
  })
  .superRefine((teacher, ctx) => {
    teacher.schedule.forEach((entry, index) => {
      if (entry.className.trim() && !(entry.subject ?? "").trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["schedule", index, "subject"],
          message: "Subject is required for busy schedule entries.",
        });
      }
    });
  });

export const absenceSchema = z.object({
  teacherId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  periods: z.array(period).min(1, "At least one period required"),
  subjectNeeded: z.string().min(1),
  className: z.string().min(1),
  room: z.string().optional(),
  notes: z.string(),
});

export const absenceUpsertSchema = absenceSchema;

const absencePeriodOverrideSchema = z.object({
  period,
  enabled: z.boolean().optional().default(false),
  subjectNeeded: z.string().trim().min(1).optional(),
  className: z.string().trim().min(1).optional(),
});

export const absenceReportV2Schema = z.object({
  teacherId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  selectedPeriods: z.array(period).min(1),
  isAllDay: z.boolean().optional().default(false),
  notes: z.string().optional().default(""),
  overrides: z.array(absencePeriodOverrideSchema).optional().default([]),
});

export const matchRequestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periods: z.array(period).min(1),
  subjectNeeded: z.string().min(1),
  excludeTeacherId: z.string().uuid(),
  className: z.string().optional(),
  profileId: scheduleProfileId.optional(),
});

export const availabilityRequestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periods: z.array(period).min(1),
  subjectNeeded: z.string().min(1).optional(),
  excludeTeacherId: z.string().uuid().optional(),
  profileId: scheduleProfileId.optional(),
});

export const assignmentSchema = z.object({
  subTeacherId: z.string().uuid(),
  periods: z.array(period).min(1),
  notificationMethod: z.array(z.enum(["email", "whatsapp"])),
});

export const assignmentRemoveSchema = z.object({
  assignmentId: z.string().uuid(),
  periods: z.array(period).min(1).optional(),
});

export const assignmentReassignSchema = z.object({
  fromAssignmentId: z.string().uuid(),
  period,
  toSubTeacherId: z.string().uuid(),
  notificationMethod: z.array(z.enum(["email", "whatsapp"])).optional(),
});

const chatActionSchema = z.object({
  type: z.enum([
    "select_teacher",
    "select_subject",
    "confirm_absence",
    "cancel_pending",
    "assign_substitute",
    "skip_assignment",
  ]),
  value: z.string().optional(),
});

export const chatTurnRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("message"),
    text: z.string().trim().min(1).max(2000),
  }),
  z.object({
    kind: z.literal("action"),
    action: chatActionSchema,
  }),
]);

export const chatSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  retentionDays: z.number().int().min(7).max(90).optional(),
});

export const semesterSchema = z
  .object({
    name: z.string().min(1),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodsPerDay: z.number().int().min(1).max(24),
    periodLabels: z.array(z.string()),
    periodTimes: z.array(
      z.object({
        start: z.string().trim().min(1),
        end: z.string().trim().min(1),
      })
    ),
    scheduleProfiles: z.array(scheduleProfileSchema).optional(),
    defaultScheduleProfileByTeacherType: z
      .object({
        secondary_teacher: scheduleProfileId.optional(),
        elementary_teacher: scheduleProfileId.optional(),
        preschool_prek_teacher: scheduleProfileId.optional(),
        teacher_assistant: scheduleProfileId.optional(),
        ell_teacher: scheduleProfileId.optional(),
        specials_teacher: scheduleProfileId.optional(),
      })
      .optional(),
    daysOfWeek: z.array(dayOfWeek),
    holidays: z.array(z.string()),
    defaultMaxSubsPerWeek: z.number().int().min(0),
    notificationDefaults: z.object({
      email: z.boolean(),
      whatsapp: z.boolean(),
    }),
  })
  .superRefine((semester, ctx) => {
    if (semester.periodTimes.length !== semester.periodsPerDay) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periodTimes"],
        message: "periodTimes length must match periodsPerDay.",
      });
    }
    if (semester.periodLabels.length !== semester.periodsPerDay) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["periodLabels"],
        message: "periodLabels length must match periodsPerDay.",
      });
    }

    const configuredProfileIds = new Set(
      (semester.scheduleProfiles ?? []).map((profile) => profile.id)
    );
    const effectiveProfileIds =
      configuredProfileIds.size > 0
        ? configuredProfileIds
        : new Set<string>(BUILT_IN_PROFILE_IDS);

    const seenProfileIds = new Set<string>();
    (semester.scheduleProfiles ?? []).forEach((profile, index) => {
      if (seenProfileIds.has(profile.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scheduleProfiles", index, "id"],
          message: `Duplicate schedule profile id: ${profile.id}`,
        });
      }
      seenProfileIds.add(profile.id);
    });

    const defaults = semester.defaultScheduleProfileByTeacherType;
    if (!defaults) return;
    Object.entries(defaults).forEach(([teacherTypeKey, profileId]) => {
      if (!profileId) return;
      if (!effectiveProfileIds.has(profileId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["defaultScheduleProfileByTeacherType", teacherTypeKey],
          message: `Unknown schedule profile id: ${profileId}`,
        });
      }
    });
  });
