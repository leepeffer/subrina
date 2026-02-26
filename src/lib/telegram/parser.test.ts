import test from "node:test";
import assert from "node:assert/strict";
import type { SemesterConfig } from "@/types";
import { parseAbsenceMessage, parseTelegramMessage } from "./parser";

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
  holidays: [],
  defaultMaxSubsPerWeek: 6,
  notificationDefaults: {
    email: false,
    whatsapp: false,
  },
};

const parseOptions = {
  semester,
  todayDate: "2026-02-23",
  maxOccurrences: 20,
};

test("parses explicit periods with ISO date", () => {
  const parsed = parseAbsenceMessage("Maria is out periods 1,2,3 2026-03-02", parseOptions);
  assert.ok(parsed);
  assert.equal(parsed?.sourceParser, "regex");
  assert.equal(parsed?.teacherQuery, "Maria");
  assert.deepEqual(parsed?.occurrences, [
    { date: "2026-03-02", periods: [1, 2, 3] },
  ]);
});

test("parses all-day message", () => {
  const parsed = parseAbsenceMessage("Prof Maria absent all day tomorrow", parseOptions);
  assert.ok(parsed);
  assert.equal(parsed?.occurrences.length, 1);
  assert.equal(parsed?.occurrences[0].periods.length, 24);
});

test("parses date ranges into multiple occurrences", () => {
  const parsed = parseAbsenceMessage(
    "Maria periods 2-4 from 2026-03-02 to 2026-03-06",
    parseOptions
  );
  assert.ok(parsed);
  assert.equal(parsed?.occurrences.length, 5);
  assert.equal(parsed?.occurrences[0].date, "2026-03-02");
  assert.deepEqual(parsed?.occurrences[0].periods, [2, 3, 4]);
});

test("parses two-digit period ranges", () => {
  const parsed = parseAbsenceMessage(
    "Maria periods 10-12 2026-03-02",
    parseOptions
  );
  assert.ok(parsed);
  assert.deepEqual(parsed?.occurrences[0]?.periods, [10, 11, 12]);
});

test("returns null when teacher cannot be extracted", () => {
  const parsed = parseAbsenceMessage("periods 1,2,3 tomorrow", parseOptions);
  assert.equal(parsed, null);
});

test("parses availability query with ordinal period phrase", () => {
  const parsed = parseTelegramMessage(
    "Who's available to cover sixth period today?",
    parseOptions
  );

  assert.ok(parsed);
  assert.equal(parsed?.intentType, "availability_query");
  assert.equal(parsed?.sourceParser, "regex");
  assert.deepEqual(parsed?.availabilitySlots, [
    { date: "2026-02-23", periods: [6] },
  ]);
});

test("parses weekday list for next week in absence message", () => {
  const parsed = parseAbsenceMessage(
    "Teacher Maria will be out on the sixth period Monday, Wednesday, and Friday next week",
    parseOptions
  );

  assert.ok(parsed);
  assert.equal(parsed?.intentType, "report_absence");
  assert.deepEqual(
    parsed?.occurrences.map((occurrence) => occurrence.date),
    ["2026-03-02", "2026-03-04", "2026-03-06"]
  );
  assert.deepEqual(parsed?.occurrences[0]?.periods, [6]);
});

test("parses availability profile hint when provided", () => {
  const parsed = parseTelegramMessage(
    "Who can cover period 3 in elementary tomorrow?",
    parseOptions
  );

  assert.ok(parsed);
  assert.equal(parsed?.intentType, "availability_query");
  assert.equal(parsed?.availabilityQuery?.profileId, "elementary");
});

test("maps all-day availability using explicit pre_k profile periods", () => {
  const parsed = parseTelegramMessage(
    "Who is available all day pre-k tomorrow?",
    parseOptions
  );

  assert.ok(parsed);
  assert.equal(parsed?.intentType, "availability_query");
  assert.equal(parsed?.availabilityQuery?.profileId, "pre_k");
  assert.equal(parsed?.availabilitySlots?.[0]?.periods.length, 16);
});
