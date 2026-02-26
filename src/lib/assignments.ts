import { v4 as uuid } from "uuid";
import { getAbsences } from "@/lib/data";
import { getDayOfWeek } from "@/lib/dates";
import type { Absence, Assignment, Period, Teacher } from "@/types";

interface AssignmentDeps {
  getAbsences: typeof getAbsences;
  createId: () => string;
}

const defaultAssignmentDeps: AssignmentDeps = {
  getAbsences,
  createId: () => uuid(),
};

function uniqueSortedPeriods(periods: Period[]): Period[] {
  return [...new Set(periods)].sort((a, b) => a - b) as Period[];
}

function uniqueNotificationMethods(
  methods: Assignment["notificationMethod"]
): Assignment["notificationMethod"] {
  return [...new Set(methods)].sort() as Assignment["notificationMethod"];
}

function cloneAssignments(assignments: Assignment[]): Assignment[] {
  return assignments.map((assignment) => ({
    ...assignment,
    periods: [...assignment.periods],
    notificationMethod: [...assignment.notificationMethod],
  }));
}

export class AssignmentConflictError extends Error {
  status: number;
  code: string;

  constructor(message: string, options: { status: number; code: string }) {
    super(message);
    this.name = "AssignmentConflictError";
    this.status = options.status;
    this.code = options.code;
  }
}

export async function assignPeriodsToAbsence(
  params: {
    absence: Absence;
    subTeacher: Teacher;
    requestedPeriods: Period[];
    notificationMethod: Assignment["notificationMethod"];
  },
  deps: AssignmentDeps = defaultAssignmentDeps
): Promise<{
  assignments: Assignment[];
  assignedPeriods: Period[];
  mergedIntoExisting: boolean;
}> {
  const requestedPeriods = uniqueSortedPeriods(params.requestedPeriods);
  if (requestedPeriods.length === 0) {
    throw new AssignmentConflictError("At least one period is required.", {
      status: 400,
      code: "missing-periods",
    });
  }

  const invalidPeriods = requestedPeriods.filter(
    (period) => !params.absence.periods.includes(period)
  );
  if (invalidPeriods.length > 0) {
    throw new AssignmentConflictError(
      `Requested period(s) are outside this absence: ${invalidPeriods.join(", ")}.`,
      { status: 400, code: "invalid-periods" }
    );
  }

  const activeAssignments = params.absence.assignments.filter(
    (assignment) => assignment.status !== "cancelled"
  );
  const coveredPeriods = new Set(activeAssignments.flatMap((assignment) => assignment.periods));
  const assignablePeriods = requestedPeriods.filter((period) => !coveredPeriods.has(period));

  if (assignablePeriods.length === 0) {
    throw new AssignmentConflictError("Selected period(s) are already covered.", {
      status: 409,
      code: "already-covered",
    });
  }

  const allAbsences = await deps.getAbsences();

  const subTeacherAbsent = allAbsences.some(
    (absence) =>
      absence.id !== params.absence.id &&
      absence.date === params.absence.date &&
      absence.teacherId === params.subTeacher.id
  );
  if (subTeacherAbsent) {
    throw new AssignmentConflictError(
      `${params.subTeacher.name} is also absent on ${params.absence.date}.`,
      { status: 409, code: "sub-is-absent" }
    );
  }

  const dayOfWeek = getDayOfWeek(params.absence.date);
  if (dayOfWeek) {
    const busyPeriods = new Set(
      params.subTeacher.schedule
        .filter((entry) => entry.day === dayOfWeek)
        .map((entry) => entry.period)
    );
    const conflictingBusy = assignablePeriods.filter((period) => busyPeriods.has(period));
    if (conflictingBusy.length > 0) {
      throw new AssignmentConflictError(
        `${params.subTeacher.name} is teaching during period(s): ${conflictingBusy.join(", ")}.`,
        { status: 409, code: "sub-is-busy" }
      );
    }
  }

  const assignedElsewherePeriods = new Set<number>();
  for (const absence of allAbsences) {
    if (absence.id === params.absence.id || absence.date !== params.absence.date) continue;
    for (const assignment of absence.assignments) {
      if (assignment.status === "cancelled") continue;
      if (assignment.subTeacherId !== params.subTeacher.id) continue;
      for (const period of assignment.periods) {
        assignedElsewherePeriods.add(period);
      }
    }
  }

  const conflictingAssigned = assignablePeriods.filter((period) =>
    assignedElsewherePeriods.has(period)
  );
  if (conflictingAssigned.length > 0) {
    throw new AssignmentConflictError(
      `${params.subTeacher.name} is already assigned as a substitute during period(s): ${conflictingAssigned.join(", ")}.`,
      { status: 409, code: "sub-already-assigned" }
    );
  }

  const assignments = [...params.absence.assignments];
  const targetIndex = assignments.findIndex(
    (assignment) =>
      assignment.subTeacherId === params.subTeacher.id &&
      assignment.status !== "cancelled" &&
      assignment.status === "assigned"
  );

  if (targetIndex >= 0) {
    const target = assignments[targetIndex];
    assignments[targetIndex] = {
      ...target,
      periods: uniqueSortedPeriods([...target.periods, ...assignablePeriods]),
      notificationMethod: uniqueNotificationMethods([
        ...target.notificationMethod,
        ...params.notificationMethod,
      ]),
    };
    return {
      assignments,
      assignedPeriods: assignablePeriods,
      mergedIntoExisting: true,
    };
  }

  const assignment: Assignment = {
    id: deps.createId(),
    subTeacherId: params.subTeacher.id,
    subTeacherName: params.subTeacher.name,
    periods: assignablePeriods,
    status: "assigned",
    notificationMethod: uniqueNotificationMethods(params.notificationMethod),
  };

  assignments.push(assignment);
  return {
    assignments,
    assignedPeriods: assignablePeriods,
    mergedIntoExisting: false,
  };
}

export function removePeriodsFromAbsence(params: {
  absence: Absence;
  assignmentId: string;
  periods?: Period[];
}): {
  assignments: Assignment[];
  removedPeriods: Period[];
  removedAssignmentId: string;
  deletedAssignmentRow: boolean;
} {
  const assignments = cloneAssignments(params.absence.assignments);
  const sourceIndex = assignments.findIndex(
    (assignment) => assignment.id === params.assignmentId
  );
  if (sourceIndex < 0) {
    throw new AssignmentConflictError("Assignment not found.", {
      status: 404,
      code: "assignment-not-found",
    });
  }

  const source = assignments[sourceIndex];
  if (!params.periods) {
    assignments.splice(sourceIndex, 1);
    return {
      assignments,
      removedPeriods: uniqueSortedPeriods(source.periods),
      removedAssignmentId: source.id,
      deletedAssignmentRow: true,
    };
  }

  const requestedPeriods = uniqueSortedPeriods(params.periods);
  if (requestedPeriods.length === 0) {
    throw new AssignmentConflictError("At least one period is required.", {
      status: 400,
      code: "missing-periods",
    });
  }

  const invalidPeriods = requestedPeriods.filter(
    (period) => !source.periods.includes(period)
  );
  if (invalidPeriods.length > 0) {
    throw new AssignmentConflictError(
      `Period(s) not found on assignment: ${invalidPeriods.join(", ")}.`,
      {
        status: 400,
        code: "assignment-period-mismatch",
      }
    );
  }

  const remainingPeriods = source.periods.filter(
    (period) => !requestedPeriods.includes(period)
  );

  if (remainingPeriods.length === 0) {
    assignments.splice(sourceIndex, 1);
    return {
      assignments,
      removedPeriods: requestedPeriods,
      removedAssignmentId: source.id,
      deletedAssignmentRow: true,
    };
  }

  assignments[sourceIndex] = {
    ...source,
    periods: uniqueSortedPeriods(remainingPeriods),
  };

  return {
    assignments,
    removedPeriods: requestedPeriods,
    removedAssignmentId: source.id,
    deletedAssignmentRow: false,
  };
}

export async function reassignPeriodOnAbsence(
  params: {
    absence: Absence;
    fromAssignmentId: string;
    period: Period;
    toSubTeacher: Teacher;
    notificationMethod: Assignment["notificationMethod"];
  },
  deps: AssignmentDeps = defaultAssignmentDeps
): Promise<{
  assignments: Assignment[];
  period: Period;
  fromAssignmentId: string;
  toSubTeacherId: string;
  mergedIntoExisting: boolean;
}> {
  const source = params.absence.assignments.find(
    (assignment) => assignment.id === params.fromAssignmentId
  );
  if (!source) {
    throw new AssignmentConflictError("Assignment not found.", {
      status: 404,
      code: "assignment-not-found",
    });
  }
  if (!source.periods.includes(params.period)) {
    throw new AssignmentConflictError(
      `Period ${params.period} is not on the source assignment.`,
      { status: 400, code: "assignment-period-mismatch" }
    );
  }
  if (source.subTeacherId === params.toSubTeacher.id) {
    throw new AssignmentConflictError(
      "Teacher is already assigned to this period.",
      { status: 400, code: "already-assigned-to-teacher" }
    );
  }

  const removed = removePeriodsFromAbsence({
    absence: params.absence,
    assignmentId: params.fromAssignmentId,
    periods: [params.period],
  });

  const rebasedAbsence: Absence = {
    ...params.absence,
    assignments: removed.assignments,
  };

  const assigned = await assignPeriodsToAbsence(
    {
      absence: rebasedAbsence,
      subTeacher: params.toSubTeacher,
      requestedPeriods: [params.period],
      notificationMethod: params.notificationMethod,
    },
    deps
  );

  return {
    assignments: assigned.assignments,
    period: params.period,
    fromAssignmentId: params.fromAssignmentId,
    toSubTeacherId: params.toSubTeacher.id,
    mergedIntoExisting: assigned.mergedIntoExisting,
  };
}
