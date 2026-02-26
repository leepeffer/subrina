import test from "node:test";
import assert from "node:assert/strict";
import { findAvailableSubsByPeriod } from "./matching";
import type { Absence, MatchRequest, Teacher } from "@/types";

function makeTeacher(overrides: Partial<Teacher> = {}): Teacher {
  return {
    id: "teacher-1",
    name: "Teacher One",
    email: "one@example.com",
    phone: "",
    subjects: [],
    isTeacherAssistant: false,
    taCanSubFor: [],
    schedule: [],
    availabilityPreferences: { preferNot: [], preferYes: [] },
    maxSubsPerWeek: 6,
    notes: "",
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRequest(overrides: Partial<MatchRequest> = {}): MatchRequest {
  return {
    date: "2026-03-02",
    periods: [2, 3],
    subjectNeeded: "English",
    excludeTeacherId: "absent-teacher",
    ...overrides,
  };
}

test("findAvailableSubsByPeriod returns independent candidates per requested period", async () => {
  const teachers: Teacher[] = [
    makeTeacher({
      id: "sub-a",
      name: "Sub A",
      schedule: [{ day: "monday", period: 3, className: "Busy P3" }],
    }),
    makeTeacher({
      id: "sub-b",
      name: "Sub B",
      schedule: [{ day: "monday", period: 2, className: "Busy P2" }],
    }),
    makeTeacher({
      id: "sub-c",
      name: "Sub C",
    }),
  ];

  const results = await findAvailableSubsByPeriod(makeRequest(), {
    getTeachers: async () => teachers,
    getAbsences: async () => [] as Absence[],
  });

  assert.deepEqual(
    results.map((entry) => entry.period),
    [2, 3]
  );

  const period2Names = results[0].candidates.map((candidate) => candidate.teacher.name);
  const period3Names = results[1].candidates.map((candidate) => candidate.teacher.name);

  assert.ok(period2Names.includes("Sub A"));
  assert.ok(!period2Names.includes("Sub B"));
  assert.ok(period3Names.includes("Sub B"));
  assert.ok(!period3Names.includes("Sub A"));
});

test("findAvailableSubsByPeriod deduplicates and sorts period requests", async () => {
  const teachers: Teacher[] = [
    makeTeacher({ id: "sub-a", name: "Sub A" }),
  ];

  const results = await findAvailableSubsByPeriod(
    makeRequest({ periods: [3, 2, 3] }),
    {
      getTeachers: async () => teachers,
      getAbsences: async () => [] as Absence[],
    }
  );

  assert.deepEqual(
    results.map((entry) => entry.period),
    [2, 3]
  );
});
