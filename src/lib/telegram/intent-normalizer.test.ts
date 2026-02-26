import test from "node:test";
import assert from "node:assert/strict";
import type { SemesterConfig } from "@/types";
import { normalizeAbsenceIntent, normalizeTelegramIntent } from "./intent-normalizer";

const semester: SemesterConfig = {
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
  holidays: ["2026-03-09"],
  defaultMaxSubsPerWeek: 6,
  notificationDefaults: {
    email: false,
    whatsapp: false,
  },
};

test("normalizes explicit periods for a single date", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: { kind: "single", date: "2026-03-02" },
      periodSpec: { kind: "explicit_periods", periods: [1, 2, 3] },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-21",
      maxOccurrences: 20,
      sourceParser: "regex",
    }
  );

  assert.deepEqual(normalized.occurrences, [
    { date: "2026-03-02", periods: [1, 2, 3] },
  ]);
});

test("maps time range to overlapping periods", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: { kind: "single", date: "2026-03-02" },
      periodSpec: { kind: "time_range", startTime: "09:00", endTime: "11:10" },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-21",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.deepEqual(normalized.occurrences, [
    { date: "2026-03-02", periods: [2, 3, 4] },
  ]);
});

test("resolves single weekday to upcoming school date", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Pietro",
      dateSpec: { kind: "single", weekday: "monday" },
      periodSpec: { kind: "all_day" },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-22",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.deepEqual(normalized.occurrences, [
    {
      date: "2026-02-23",
      periods: Array.from({ length: 24 }, (_, index) => index + 1),
    },
  ]);
});

test("expands date ranges into school-day occurrences", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: {
        kind: "range",
        startDate: "2026-03-02",
        endDate: "2026-03-06",
      },
      periodSpec: { kind: "explicit_periods", periods: [2, 3, 4] },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-21",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.equal(normalized.occurrences.length, 5);
  assert.equal(normalized.occurrences[0].date, "2026-03-02");
  assert.equal(normalized.occurrences[4].date, "2026-03-06");
});

test("expands recurring weekdays and enforces max occurrence cap", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: {
        kind: "recurring",
        weekdays: ["monday"],
        startDate: "2026-03-01",
        endDate: "2026-04-30",
        intervalWeeks: 1,
      },
      periodSpec: { kind: "all_day" },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-21",
      maxOccurrences: 3,
      sourceParser: "ai",
    }
  );

  assert.equal(normalized.occurrences.length, 3);
  assert.ok(
    normalized.warnings.some((warning) =>
      warning.includes("Occurrence count exceeded limit")
    )
  );
});

test("filters weekends and holidays from occurrence dates", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: {
        kind: "range",
        startDate: "2026-03-06",
        endDate: "2026-03-10",
      },
      periodSpec: { kind: "explicit_periods", periods: [1] },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-21",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.deepEqual(
    normalized.occurrences.map((occurrence) => occurrence.date),
    ["2026-03-06", "2026-03-10"]
  );
});

test("resolves weekday list with next week reference", () => {
  const normalized = normalizeAbsenceIntent(
    {
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: {
        kind: "weekday_list",
        weekdays: ["monday", "wednesday", "friday"],
        weekRef: "next_week",
      },
      periodSpec: { kind: "explicit_periods", periods: [6] },
      confidence: 0.9,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-23",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.deepEqual(
    normalized.occurrences.map((occurrence) => occurrence.date),
    ["2026-03-02", "2026-03-04", "2026-03-06"]
  );
});

test("normalizes availability query slots", () => {
  const normalized = normalizeTelegramIntent(
    {
      intentType: "availability_query",
      teacherQuery: null,
      dateSpec: null,
      periodSpec: null,
      availabilityQuery: {
        dateSpec: { kind: "single", relative: "today" },
        periodSpec: { kind: "explicit_periods", periods: [6] },
        subjectNeeded: null,
        excludeTeacherQuery: null,
      },
      qnaQuestion: null,
      confidence: 0.8,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-23",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.equal(normalized.intentType, "availability_query");
  assert.deepEqual(normalized.availabilitySlots, [
    { date: "2026-02-23", periods: [6] },
  ]);
});

test("normalizes all-day availability using explicit profile periods", () => {
  const normalized = normalizeTelegramIntent(
    {
      intentType: "availability_query",
      teacherQuery: null,
      dateSpec: null,
      periodSpec: null,
      availabilityQuery: {
        dateSpec: { kind: "single", relative: "today" },
        periodSpec: { kind: "all_day" },
        profileId: "pre_k",
        subjectNeeded: null,
        excludeTeacherQuery: null,
      },
      qnaQuestion: null,
      confidence: 0.8,
      missingFields: [],
      warnings: [],
      notes: "",
    },
    {
      semester,
      todayDate: "2026-02-23",
      maxOccurrences: 20,
      sourceParser: "ai",
    }
  );

  assert.equal(normalized.intentType, "availability_query");
  assert.equal(normalized.availabilitySlots?.[0]?.periods.length, 16);
  assert.equal(normalized.missingFields.includes("profile"), false);
});
