import test from "node:test";
import assert from "node:assert/strict";
import type { Absence } from "@/types";
import {
  resolveAbsenceIntentWithFallback,
  resolveTelegramIntentWithFallback,
} from "./intent-pipeline";
import {
  buildMultiDateSuggestionDigest,
  upsertAbsenceForOccurrence,
} from "./handlers";
import type { ParsedAbsenceIntentV2 } from "./types";

function buildIntent(overrides: Partial<ParsedAbsenceIntentV2> = {}): ParsedAbsenceIntentV2 {
  return {
    intentType: "report_absence",
    teacherQuery: "Maria",
    dateSpec: { kind: "single", date: "2026-03-02" },
    periodSpec: { kind: "explicit_periods", periods: [1, 2] },
    occurrences: [{ date: "2026-03-02", periods: [1, 2] }],
    confidence: 0.9,
    missingFields: [],
    warnings: [],
    notes: "",
    sourceParser: "ai",
    ...overrides,
  };
}

test("uses AI intent when confidence and required fields are valid", async () => {
  let regexCalls = 0;
  const aiIntent = buildIntent();

  const resolved = await resolveAbsenceIntentWithFallback({
    minConfidence: 0.65,
    parseAI: async () => aiIntent,
    parseRegex: () => {
      regexCalls += 1;
      return buildIntent({ sourceParser: "regex" });
    },
  });

  assert.equal(resolved?.sourceParser, "ai");
  assert.equal(regexCalls, 0);
});

test("falls back to regex when AI parser returns null", async () => {
  const resolved = await resolveAbsenceIntentWithFallback({
    minConfidence: 0.65,
    parseAI: async () => null,
    parseRegex: () => buildIntent({ sourceParser: "regex", confidence: 0.5 }),
  });

  assert.equal(resolved?.sourceParser, "regex");
});

test("uses AI availability intent when confidence and fields are valid", async () => {
  const resolved = await resolveTelegramIntentWithFallback({
    minConfidence: 0.65,
    parseAI: async () =>
      buildIntent({
        intentType: "availability_query",
        teacherQuery: null,
        dateSpec: null,
        periodSpec: null,
        occurrences: [],
        availabilitySlots: [{ date: "2026-03-02", periods: [6] }],
        availabilityQuery: {
          dateSpec: { kind: "single", date: "2026-03-02" },
          periodSpec: { kind: "explicit_periods", periods: [6] },
          subjectNeeded: null,
          excludeTeacherQuery: null,
        },
        sourceParser: "ai",
        confidence: 0.8,
      }),
    parseRegex: () =>
      buildIntent({
        intentType: "availability_query",
        teacherQuery: null,
        dateSpec: null,
        periodSpec: null,
        occurrences: [],
        availabilitySlots: [{ date: "2026-03-02", periods: [6] }],
        availabilityQuery: {
          dateSpec: { kind: "single", date: "2026-03-02" },
          periodSpec: { kind: "explicit_periods", periods: [6] },
          subjectNeeded: null,
          excludeTeacherQuery: null,
        },
        sourceParser: "regex",
      }),
  });

  assert.equal(resolved?.intentType, "availability_query");
  assert.equal(resolved?.sourceParser, "ai");
});

test("accepts AI general_qna intent with moderate confidence", async () => {
  const resolved = await resolveTelegramIntentWithFallback({
    minConfidence: 0.65,
    parseAI: async () =>
      buildIntent({
        intentType: "general_qna",
        teacherQuery: null,
        dateSpec: null,
        periodSpec: null,
        occurrences: [],
        availabilitySlots: [],
        qnaQuestion: "How do I report an absence?",
        sourceParser: "ai",
        confidence: 0.55,
      }),
    parseRegex: () => null,
  });

  assert.equal(resolved?.intentType, "general_qna");
  assert.equal(resolved?.sourceParser, "ai");
});

test("falls back to regex when AI confidence is below threshold", async () => {
  const resolved = await resolveAbsenceIntentWithFallback({
    minConfidence: 0.65,
    parseAI: async () => buildIntent({ confidence: 0.4 }),
    parseRegex: () => buildIntent({ sourceParser: "regex", confidence: 0.5 }),
  });

  assert.equal(resolved?.sourceParser, "regex");
});

test("upserts duplicate absence by merging periods instead of creating duplicate", async () => {
  const store: Absence[] = [];
  let idCounter = 0;

  const deps = {
    findAbsencesByTeacherAndDate: async (teacherId: string, date: string) =>
      store.filter((absence) => absence.teacherId === teacherId && absence.date === date),
    getTeacher: async () => ({
      id: "teacher-1",
      name: "Maria",
      email: "",
      phone: "",
      subjects: ["English"],
      isTeacherAssistant: false,
      taCanSubFor: [],
      schedule: [],
      availabilityPreferences: { preferNot: [], preferYes: [] },
      maxSubsPerWeek: 5,
      notes: "",
      createdAt: "2026-02-21T00:00:00.000Z",
      updatedAt: "2026-02-21T00:00:00.000Z",
    }),
    addAbsence: async (absence: Absence) => {
      store.push(absence);
    },
    getSemester: async () => ({
      name: "Test Semester",
      startDate: "2026-01-22",
      endDate: "2026-06-11",
      periodsPerDay: 8,
      periodLabels: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"],
      periodTimes: [
        { start: "08:13", end: "09:00" },
        { start: "09:03", end: "09:50" },
        { start: "09:53", end: "10:40" },
        { start: "10:43", end: "11:30" },
        { start: "11:33", end: "12:20" },
        { start: "12:23", end: "13:10" },
        { start: "13:13", end: "14:00" },
        { start: "14:03", end: "14:50" },
      ],
      daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      holidays: [],
      defaultMaxSubsPerWeek: 6,
      notificationDefaults: { email: false, whatsapp: false },
    }),
    updateAbsence: async (id: string, updates: Partial<Absence>) => {
      const index = store.findIndex((absence) => absence.id === id);
      if (index < 0) return null;
      store[index] = { ...store[index], ...updates, id: store[index].id };
      return store[index];
    },
    createId: () => `id-${++idCounter}`,
    nowIso: () => "2026-02-21T00:00:00.000Z",
  };

  const first = await upsertAbsenceForOccurrence(
    {
      teacherId: "teacher-1",
      teacherName: "Maria",
      occurrence: { date: "2026-03-02", periods: [1, 2] },
      subjectNeeded: "English",
      className: "English 6A",
      notes: "Reported via Telegram",
    },
    deps
  );

  const second = await upsertAbsenceForOccurrence(
    {
      teacherId: "teacher-1",
      teacherName: "Maria",
      occurrence: { date: "2026-03-02", periods: [2, 3] },
      subjectNeeded: "English",
      className: "English 6A",
      notes: "Reported via Telegram",
    },
    deps
  );

  assert.equal(first.action, "created");
  assert.equal(second.action, "updated");
  assert.equal(store.length, 1);
  assert.deepEqual(store[0].periods, [1, 2, 3]);
});

test("filters no-sub-required periods before upserting absence", async () => {
  const store: Absence[] = [];

  const deps = {
    findAbsencesByTeacherAndDate: async () => [],
    getTeacher: async () => ({
      id: "teacher-1",
      name: "Maria",
      email: "",
      phone: "",
      subjects: ["English"],
      isTeacherAssistant: false,
      taCanSubFor: [],
      schedule: [
        {
          day: "monday" as const,
          period: 1 as const,
          className: "English 6A",
          coverageRequirement: "requires_sub" as const,
        },
        {
          day: "monday" as const,
          period: 2 as const,
          className: "Chapel",
          coverageRequirement: "no_sub_required" as const,
        },
      ],
      availabilityPreferences: { preferNot: [], preferYes: [] },
      maxSubsPerWeek: 5,
      notes: "",
      createdAt: "2026-02-21T00:00:00.000Z",
      updatedAt: "2026-02-21T00:00:00.000Z",
    }),
    addAbsence: async (absence: Absence) => {
      store.push(absence);
    },
    getSemester: async () => ({
      name: "Test Semester",
      startDate: "2026-01-22",
      endDate: "2026-06-11",
      periodsPerDay: 8,
      periodLabels: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"],
      periodTimes: [
        { start: "08:13", end: "09:00" },
        { start: "09:03", end: "09:50" },
        { start: "09:53", end: "10:40" },
        { start: "10:43", end: "11:30" },
        { start: "11:33", end: "12:20" },
        { start: "12:23", end: "13:10" },
        { start: "13:13", end: "14:00" },
        { start: "14:03", end: "14:50" },
      ],
      daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      holidays: [],
      defaultMaxSubsPerWeek: 6,
      notificationDefaults: { email: false, whatsapp: false },
    }),
    updateAbsence: async () => null,
    createId: () => "id-1",
    nowIso: () => "2026-02-21T00:00:00.000Z",
  };

  const result = await upsertAbsenceForOccurrence(
    {
      teacherId: "teacher-1",
      teacherName: "Maria",
      occurrence: { date: "2026-03-02", periods: [1, 2] },
      subjectNeeded: "English",
      className: "English 6A",
      notes: "Reported via Telegram",
    },
    deps
  );

  assert.equal(result.action, "created");
  assert.deepEqual(store[0].periods, [1]);
});

test("throws when all requested periods are no-sub-required", async () => {
  const deps = {
    findAbsencesByTeacherAndDate: async () => [],
    getTeacher: async () => ({
      id: "teacher-1",
      name: "Maria",
      email: "",
      phone: "",
      subjects: ["English"],
      isTeacherAssistant: false,
      taCanSubFor: [],
      schedule: [
        {
          day: "monday" as const,
          period: 2 as const,
          className: "Chapel",
          coverageRequirement: "no_sub_required" as const,
        },
      ],
      availabilityPreferences: { preferNot: [], preferYes: [] },
      maxSubsPerWeek: 5,
      notes: "",
      createdAt: "2026-02-21T00:00:00.000Z",
      updatedAt: "2026-02-21T00:00:00.000Z",
    }),
    addAbsence: async () => undefined,
    getSemester: async () => ({
      name: "Test Semester",
      startDate: "2026-01-22",
      endDate: "2026-06-11",
      periodsPerDay: 8,
      periodLabels: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"],
      periodTimes: [
        { start: "08:13", end: "09:00" },
        { start: "09:03", end: "09:50" },
        { start: "09:53", end: "10:40" },
        { start: "10:43", end: "11:30" },
        { start: "11:33", end: "12:20" },
        { start: "12:23", end: "13:10" },
        { start: "13:13", end: "14:00" },
        { start: "14:03", end: "14:50" },
      ],
      daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      holidays: [],
      defaultMaxSubsPerWeek: 6,
      notificationDefaults: { email: false, whatsapp: false },
    }),
    updateAbsence: async () => null,
    createId: () => "id-1",
    nowIso: () => "2026-02-21T00:00:00.000Z",
  };

  await assert.rejects(
    upsertAbsenceForOccurrence(
      {
        teacherId: "teacher-1",
        teacherName: "Maria",
        occurrence: { date: "2026-03-02", periods: [2] },
        subjectNeeded: "English",
        className: "English 6A",
        notes: "Reported via Telegram",
      },
      deps
    ),
    /do not require substitute coverage/
  );
});

test("builds multi-date suggestion digest with per-date suggestions", () => {
  const digest = buildMultiDateSuggestionDigest(
    "Maria",
    "English",
    [
      {
        date: "2026-03-02",
        periods: [1, 2],
        action: "created",
        suggestions: ["John Doe (score 100)", "Ana Lima (score 95)"],
      },
      {
        date: "2026-03-03",
        periods: [1, 2],
        action: "updated",
        suggestions: [],
      },
    ],
    2
  );

  assert.ok(digest.includes("Processed 2 absence date(s)"));
  assert.ok(digest.includes("(created)"));
  assert.ok(digest.includes("(updated)"));
  assert.ok(digest.includes("No available substitutes."));
});
