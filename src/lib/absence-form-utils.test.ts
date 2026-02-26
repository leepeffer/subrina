import test from "node:test";
import assert from "node:assert/strict";
import {
  expandSchoolDatesInRange,
  filterTeachersByPrefix,
  formatPeriodTimeCompact,
} from "./absence-form-utils";
import type { SemesterConfig } from "@/types";

test("filterTeachersByPrefix uses case-insensitive prefix matching", () => {
  const teachers = [
    { id: "1", name: "Joel Rast" },
    { id: "2", name: "Maria Silva" },
    { id: "3", name: "john smith" },
  ];

  const results = filterTeachersByPrefix(teachers, "J");
  assert.deepEqual(
    results.map((teacher) => teacher.name),
    ["Joel Rast", "john smith"]
  );
});

test("filterTeachersByPrefix does not match non-prefix names", () => {
  const teachers = [
    { id: "1", name: "Joel Rast" },
    { id: "2", name: "Maria Silva" },
  ];

  const results = filterTeachersByPrefix(teachers, "ras");
  assert.equal(results.length, 0);
});

test("expandSchoolDatesInRange includes endpoints and skips weekends without semester", () => {
  const dates = expandSchoolDatesInRange("2026-02-20", "2026-02-24", null);
  assert.deepEqual(dates, ["2026-02-20", "2026-02-23", "2026-02-24"]);
});

test("expandSchoolDatesInRange excludes holidays and semester out-of-bounds dates", () => {
  const semester: SemesterConfig = {
    name: "Spring 2026",
    startDate: "2026-02-20",
    endDate: "2026-03-31",
    periodsPerDay: 8,
    periodLabels: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"],
    periodTimes: [
      { start: "08:00", end: "09:00" },
      { start: "09:00", end: "10:00" },
      { start: "10:00", end: "11:00" },
      { start: "11:00", end: "12:00" },
      { start: "12:00", end: "13:00" },
      { start: "13:00", end: "14:00" },
      { start: "14:00", end: "15:00" },
      { start: "15:00", end: "16:00" },
    ],
    daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    holidays: ["2026-02-23"],
    defaultMaxSubsPerWeek: 6,
    notificationDefaults: {
      email: true,
      whatsapp: false,
    },
  };

  const dates = expandSchoolDatesInRange("2026-02-19", "2026-02-24", semester);
  assert.deepEqual(dates, ["2026-02-20", "2026-02-24"]);
});

test("formatPeriodTimeCompact outputs compact am/pm labels", () => {
  assert.equal(formatPeriodTimeCompact("8:00", "9:00"), "8am-9am");
  assert.equal(formatPeriodTimeCompact("13:15", "14:45"), "1:15pm-2:45pm");
});
