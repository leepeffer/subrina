import test from "node:test";
import assert from "node:assert/strict";
import { planTeacherScheduleSubjectCanonicalization } from "./migrate-schedule-subjects-canonical-v7";

const SUBJECT_CATALOG = [
  "Mathematics",
  "English",
  "Science",
  "History",
  "Geography",
  "Physics",
  "Chemistry",
  "Biology",
  "Art",
  "Music",
  "Physical Education",
  "Computer Science",
  "Foreign Language",
  "Social Studies",
  "Portugues",
  "General",
];

test("migration plan canonicalizes known aliases and non-instructional rows", () => {
  const nowIso = "2026-02-24T00:00:00.000Z";
  const plan = planTeacherScheduleSubjectCanonicalization({
    teachers: [
      {
        id: "t-1",
        name: "Teacher One",
        schedule: [
          { day: "monday", period: 1, className: "PORT 1st grade", subject: "PORT" },
          { day: "monday", period: 2, className: "Math support", subject: "" },
          { day: "monday", period: 3, className: "Student Lunch", subject: "Lunch" },
          { day: "monday", period: 4, className: "Bible", subject: "Bible" },
        ],
      },
    ],
    subjectCatalog: SUBJECT_CATALOG,
    nowIso,
    willPersistGeneral: false,
  });

  assert.equal(plan.summary.teachersChanged, 1);
  assert.equal(plan.summary.rowsChanged, 3);
  assert.equal(plan.summary.unresolvedRows, 1);

  const updated = plan.teacherUpdatesById.get("t-1");
  assert.ok(updated);
  assert.deepEqual(
    updated?.schedule.map((entry) => entry.subject),
    ["Portugues", "Mathematics", "General", "Bible"]
  );
});

test("migration plan is idempotent", () => {
  const nowIso = "2026-02-24T00:00:00.000Z";
  const basePlan = planTeacherScheduleSubjectCanonicalization({
    teachers: [
      {
        id: "t-1",
        name: "Teacher One",
        schedule: [
          { day: "monday", period: 1, className: "PORT 1st grade", subject: "PORT" },
          { day: "monday", period: 2, className: "Math support", subject: "" },
          { day: "monday", period: 3, className: "Student Lunch", subject: "Lunch" },
        ],
      },
    ],
    subjectCatalog: SUBJECT_CATALOG,
    nowIso,
    willPersistGeneral: false,
  });

  const afterFirst = basePlan.teacherUpdatesById.get("t-1");
  assert.ok(afterFirst);

  const secondPlan = planTeacherScheduleSubjectCanonicalization({
    teachers: [{ id: "t-1", ...(afterFirst as object) }],
    subjectCatalog: SUBJECT_CATALOG,
    nowIso,
    willPersistGeneral: false,
  });

  assert.equal(secondPlan.summary.teachersChanged, 0);
  assert.equal(secondPlan.summary.rowsChanged, 0);
});
