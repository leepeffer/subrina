import test from "node:test";
import assert from "node:assert/strict";
import {
  AssignmentConflictError,
  assignPeriodsToAbsence,
  removePeriodsFromAbsence,
  reassignPeriodOnAbsence,
} from "./assignments";
import type { Absence, Assignment, Period, Teacher } from "@/types";

function makeTeacher(overrides: Partial<Teacher> = {}): Teacher {
  return {
    id: "teacher-1",
    name: "Teacher One",
    email: "one@example.com",
    phone: "",
    subjects: ["Math"],
    isTeacherAssistant: false,
    taCanSubFor: [],
    schedule: [],
    availabilityPreferences: { preferNot: [], preferYes: [] },
    maxSubsPerWeek: 5,
    notes: "",
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeAbsence(overrides: Partial<Absence> = {}): Absence {
  return {
    id: "absence-1",
    teacherId: "absent-teacher",
    teacherName: "Absent Teacher",
    date: "2026-03-02",
    periods: [1, 2, 3],
    subjectNeeded: "Math",
    className: "Math 7A",
    assignments: [],
    notes: "",
    reportedAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeAssignment(overrides: Partial<Assignment> = {}): Assignment {
  return {
    id: "asgn-1",
    subTeacherId: "sub-1",
    subTeacherName: "Sub One",
    periods: [1],
    status: "assigned",
    notificationMethod: [],
    ...overrides,
  };
}

test("assignPeriodsToAbsence merges periods into existing assignment row by teacher", async () => {
  const absence = makeAbsence({
    assignments: [
      makeAssignment({
        id: "asgn-existing",
        subTeacherId: "sub-1",
        subTeacherName: "Sub One",
        periods: [1],
        notificationMethod: ["email"],
      }),
    ],
  });
  const subTeacher = makeTeacher({ id: "sub-1", name: "Sub One" });

  const result = await assignPeriodsToAbsence(
    {
      absence,
      subTeacher,
      requestedPeriods: [2] as Period[],
      notificationMethod: ["whatsapp"],
    },
    {
      getAbsences: async () => [absence],
      createId: () => "new-id",
    }
  );

  assert.equal(result.mergedIntoExisting, true);
  assert.deepEqual(result.assignedPeriods, [2]);
  assert.equal(result.assignments.length, 1);
  assert.deepEqual(result.assignments[0].periods, [1, 2]);
  assert.deepEqual(result.assignments[0].notificationMethod, ["email", "whatsapp"]);
});

test("assignPeriodsToAbsence rejects already covered periods", async () => {
  const absence = makeAbsence({
    assignments: [makeAssignment({ periods: [2] })],
  });
  const subTeacher = makeTeacher({ id: "sub-2", name: "Sub Two" });

  await assert.rejects(
    assignPeriodsToAbsence(
      {
        absence,
        subTeacher,
        requestedPeriods: [2] as Period[],
        notificationMethod: [],
      },
      {
        getAbsences: async () => [absence],
        createId: () => "new-id",
      }
    ),
    (error: unknown) =>
      error instanceof AssignmentConflictError &&
      error.code === "already-covered" &&
      error.status === 409
  );
});

test("assignPeriodsToAbsence rejects substitute teaching conflicts", async () => {
  const absence = makeAbsence();
  const subTeacher = makeTeacher({
    id: "sub-2",
    name: "Sub Two",
    schedule: [
      {
        day: "monday",
        period: 3,
        className: "Science",
      },
    ],
  });

  await assert.rejects(
    assignPeriodsToAbsence(
      {
        absence,
        subTeacher,
        requestedPeriods: [3] as Period[],
        notificationMethod: [],
      },
      {
        getAbsences: async () => [absence],
        createId: () => "new-id",
      }
    ),
    (error: unknown) =>
      error instanceof AssignmentConflictError &&
      error.code === "sub-is-busy" &&
      error.status === 409
  );
});

test("assignPeriodsToAbsence rejects substitute already assigned elsewhere", async () => {
  const absence = makeAbsence();
  const otherAbsence = makeAbsence({
    id: "absence-2",
    teacherId: "other-absent",
    assignments: [
      makeAssignment({
        subTeacherId: "sub-2",
        subTeacherName: "Sub Two",
        periods: [3],
      }),
    ],
  });
  const subTeacher = makeTeacher({ id: "sub-2", name: "Sub Two" });

  await assert.rejects(
    assignPeriodsToAbsence(
      {
        absence,
        subTeacher,
        requestedPeriods: [3] as Period[],
        notificationMethod: [],
      },
      {
        getAbsences: async () => [absence, otherAbsence],
        createId: () => "new-id",
      }
    ),
    (error: unknown) =>
      error instanceof AssignmentConflictError &&
      error.code === "sub-already-assigned" &&
      error.status === 409
  );
});

test("assignPeriodsToAbsence adds new assignment for valid single period", async () => {
  const absence = makeAbsence({
    assignments: [makeAssignment({ periods: [1], subTeacherId: "sub-1" })],
  });
  const subTeacher = makeTeacher({ id: "sub-2", name: "Sub Two" });

  const result = await assignPeriodsToAbsence(
    {
      absence,
      subTeacher,
      requestedPeriods: [2] as Period[],
      notificationMethod: [],
    },
    {
      getAbsences: async () => [absence],
      createId: () => "new-assignment-id",
    }
  );

  assert.equal(result.mergedIntoExisting, false);
  assert.deepEqual(result.assignedPeriods, [2]);
  assert.equal(result.assignments.length, 2);
  const created = result.assignments.find((assignment) => assignment.id === "new-assignment-id");
  assert.ok(created);
  assert.deepEqual(created?.periods, [2]);
  assert.equal(created?.subTeacherId, "sub-2");
});

test("assignPeriodsToAbsence accepts valid multi-period assignment", async () => {
  const absence = makeAbsence({
    periods: [1, 2, 3, 4],
    assignments: [makeAssignment({ periods: [1], subTeacherId: "sub-1" })],
  });
  const subTeacher = makeTeacher({ id: "sub-3", name: "Sub Three" });

  const result = await assignPeriodsToAbsence(
    {
      absence,
      subTeacher,
      requestedPeriods: [2, 4] as Period[],
      notificationMethod: [],
    },
    {
      getAbsences: async () => [absence],
      createId: () => "multi-id",
    }
  );

  assert.equal(result.mergedIntoExisting, false);
  assert.deepEqual(result.assignedPeriods, [2, 4]);
  const created = result.assignments.find((assignment) => assignment.id === "multi-id");
  assert.ok(created);
  assert.deepEqual(created?.periods, [2, 4]);
});

test("assignPeriodsToAbsence bulk assignment merges into same teacher row", async () => {
  const absence = makeAbsence({
    periods: [1, 2, 3, 4],
    assignments: [
      makeAssignment({
        id: "asgn-existing",
        subTeacherId: "sub-9",
        subTeacherName: "Sub Nine",
        periods: [1],
      }),
    ],
  });
  const subTeacher = makeTeacher({ id: "sub-9", name: "Sub Nine" });

  const result = await assignPeriodsToAbsence(
    {
      absence,
      subTeacher,
      requestedPeriods: [2, 3] as Period[],
      notificationMethod: [],
    },
    {
      getAbsences: async () => [absence],
      createId: () => "unused",
    }
  );

  assert.equal(result.mergedIntoExisting, true);
  assert.equal(result.assignments.length, 1);
  assert.deepEqual(result.assignments[0].periods, [1, 2, 3]);
});

test("removePeriodsFromAbsence removes one period and keeps assignment row", () => {
  const absence = makeAbsence({
    assignments: [
      makeAssignment({
        id: "asgn-existing",
        periods: [1, 2, 3],
      }),
    ],
  });

  const result = removePeriodsFromAbsence({
    absence,
    assignmentId: "asgn-existing",
    periods: [2] as Period[],
  });

  assert.equal(result.deletedAssignmentRow, false);
  assert.deepEqual(result.removedPeriods, [2]);
  assert.equal(result.assignments.length, 1);
  assert.deepEqual(result.assignments[0].periods, [1, 3]);
});

test("removePeriodsFromAbsence removes row when last period removed", () => {
  const absence = makeAbsence({
    assignments: [
      makeAssignment({
        id: "asgn-existing",
        periods: [2],
      }),
    ],
  });

  const result = removePeriodsFromAbsence({
    absence,
    assignmentId: "asgn-existing",
    periods: [2] as Period[],
  });

  assert.equal(result.deletedAssignmentRow, true);
  assert.equal(result.assignments.length, 0);
});

test("reassignPeriodOnAbsence moves period to another teacher", async () => {
  const absence = makeAbsence({
    periods: [1, 2, 3],
    assignments: [
      makeAssignment({
        id: "source-asgn",
        subTeacherId: "sub-1",
        subTeacherName: "Sub One",
        periods: [2, 3],
      }),
    ],
  });
  const targetSub = makeTeacher({ id: "sub-2", name: "Sub Two" });

  const result = await reassignPeriodOnAbsence(
    {
      absence,
      fromAssignmentId: "source-asgn",
      period: 2,
      toSubTeacher: targetSub,
      notificationMethod: [],
    },
    {
      getAbsences: async () => [absence],
      createId: () => "new-asgn",
    }
  );

  assert.deepEqual(result.period, 2);
  assert.equal(result.assignments.length, 2);
  const source = result.assignments.find((assignment) => assignment.id === "source-asgn");
  assert.ok(source);
  assert.deepEqual(source?.periods, [3]);
  const target = result.assignments.find((assignment) => assignment.id === "new-asgn");
  assert.ok(target);
  assert.deepEqual(target?.periods, [2]);
});

test("reassignPeriodOnAbsence rejects when target teacher is unavailable", async () => {
  const absence = makeAbsence({
    assignments: [
      makeAssignment({
        id: "source-asgn",
        subTeacherId: "sub-1",
        subTeacherName: "Sub One",
        periods: [2],
      }),
    ],
  });
  const busySub = makeTeacher({
    id: "sub-2",
    name: "Sub Two",
    schedule: [
      {
        day: "monday",
        period: 2,
        className: "Biology",
      },
    ],
  });

  await assert.rejects(
    reassignPeriodOnAbsence(
      {
        absence,
        fromAssignmentId: "source-asgn",
        period: 2,
        toSubTeacher: busySub,
        notificationMethod: [],
      },
      {
        getAbsences: async () => [absence],
        createId: () => "unused",
      }
    ),
    (error: unknown) =>
      error instanceof AssignmentConflictError && error.code === "sub-is-busy"
  );
});
