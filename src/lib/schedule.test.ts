import test from "node:test";
import assert from "node:assert/strict";
import {
  filterCoverageRequiredPeriodsForTeacherDate,
  inferSingleSubjectFromScheduleEntries,
  inferSubjectCandidatesFromScheduleEntries,
  inferSubjectFromClassName,
} from "@/lib/schedule";
import type { Period, Teacher } from "@/types";

function teacherWithSchedule(schedule: Teacher["schedule"]): Pick<Teacher, "schedule"> {
  return { schedule };
}

test("inferSubjectFromClassName extracts prefix before grade marker", () => {
  assert.equal(inferSubjectFromClassName("English 6A"), "English");
  assert.equal(inferSubjectFromClassName("Physics 10"), "Physics");
});

test("inferSubjectCandidatesFromScheduleEntries returns unique subjects", () => {
  const subjects = inferSubjectCandidatesFromScheduleEntries([
    { className: "English 6A" },
    { className: "English 7B" },
    { className: "Science 8A" },
  ]);

  assert.deepEqual(subjects, ["English", "Science"]);
});

test("inferSingleSubjectFromScheduleEntries returns one subject only when unambiguous", () => {
  const single = inferSingleSubjectFromScheduleEntries([
    { className: "Math 7A" },
    { className: "Math 8B" },
  ]);
  const ambiguous = inferSingleSubjectFromScheduleEntries([
    { className: "Math 7A" },
    { className: "Science 7A" },
  ]);

  assert.equal(single, "Math");
  assert.equal(ambiguous, undefined);
});

test("filterCoverageRequiredPeriodsForTeacherDate keeps only sub-required scheduled periods", () => {
  const teacher = teacherWithSchedule([
    {
      day: "monday",
      period: 1,
      className: "Math",
      coverageRequirement: "requires_sub",
    },
    {
      day: "monday",
      period: 2,
      className: "Chapel",
      coverageRequirement: "no_sub_required",
    },
    {
      day: "monday",
      period: 4,
      className: "Science",
      coverageRequirement: "requires_sub",
    },
  ]);

  const result = filterCoverageRequiredPeriodsForTeacherDate({
    teacher,
    date: "2026-02-23",
    periods: [4, 1, 2, 3] as Period[],
  });

  assert.deepEqual(result, [1, 4]);
});

test("filterCoverageRequiredPeriodsForTeacherDate returns empty when day has no sub-required periods", () => {
  const teacher = teacherWithSchedule([
    {
      day: "monday",
      period: 2,
      className: "Connections",
      coverageRequirement: "no_sub_required",
    },
  ]);

  const result = filterCoverageRequiredPeriodsForTeacherDate({
    teacher,
    date: "2026-02-23",
    periods: [1, 2, 3] as Period[],
  });

  assert.deepEqual(result, []);
});

test("filterCoverageRequiredPeriodsForTeacherDate falls back to requested periods when no schedule entries exist for day", () => {
  const teacher = teacherWithSchedule([
    {
      day: "monday",
      period: 1,
      className: "Math",
      coverageRequirement: "requires_sub",
    },
  ]);

  const result = filterCoverageRequiredPeriodsForTeacherDate({
    teacher,
    date: "2026-02-24",
    periods: [3, 1, 3, 2] as Period[],
  });

  assert.deepEqual(result, [1, 2, 3]);
});
