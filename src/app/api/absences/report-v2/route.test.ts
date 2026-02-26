import test from "node:test";
import assert from "node:assert/strict";
import {
  pickFirstEntryPerPeriod,
  removePeriodFromAssignments,
  resolveRowForPeriod,
} from "./route";
import type { Assignment, ScheduleEntry } from "@/types";

test("pickFirstEntryPerPeriod keeps first duplicate and reports duplicates", () => {
  const entries: ScheduleEntry[] = [
    {
      day: "monday",
      period: 1,
      className: "English 6A",
      subject: "English",
    },
    {
      day: "monday",
      period: 1,
      className: "English 7A",
      subject: "English",
    },
    {
      day: "monday",
      period: 2,
      className: "Math 7A",
      subject: "Mathematics",
    },
  ];

  const result = pickFirstEntryPerPeriod(entries);
  assert.equal(result.byPeriod.get(1)?.className, "English 6A");
  assert.equal(result.byPeriod.get(2)?.className, "Math 7A");
  assert.deepEqual(result.duplicatePeriods, [1]);
});

test("removePeriodFromAssignments strips period and drops empty assignments", () => {
  const assignments: Assignment[] = [
    {
      id: "a1",
      subTeacherId: "t1",
      subTeacherName: "Sub One",
      periods: [1, 2],
      status: "assigned",
      notificationMethod: [],
    },
    {
      id: "a2",
      subTeacherId: "t2",
      subTeacherName: "Sub Two",
      periods: [2],
      status: "assigned",
      notificationMethod: [],
    },
  ];

  const result = removePeriodFromAssignments(assignments, 2);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "a1");
  assert.deepEqual(result[0].periods, [1]);
});

test("resolveRowForPeriod prefers enabled override values", () => {
  const resolved = resolveRowForPeriod({
    period: 3,
    entry: {
      day: "monday",
      period: 3,
      className: "Science 8A",
      subject: "Science",
    },
    override: {
      period: 3,
      enabled: true,
      className: "Biology 8A",
      subjectNeeded: "Biology",
    },
  });

  assert.deepEqual(resolved, {
    period: 3,
    className: "Biology 8A",
    subjectNeeded: "Biology",
  });
});

test("resolveRowForPeriod returns null when subject is missing", () => {
  const resolved = resolveRowForPeriod({
    period: 4,
    entry: {
      day: "monday",
      period: 4,
      className: "History 9A",
      subject: "",
    },
    override: undefined,
  });

  assert.equal(resolved, null);
});
