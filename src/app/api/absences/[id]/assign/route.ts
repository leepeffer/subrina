import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import {
  getAbsence,
  getAbsences,
  getSemester,
  getTeacher,
  getTeachers,
  updateAbsence,
} from "@/lib/data";
import { assignmentSchema } from "@/lib/validation";
import {
  areCoverageWindowsFullyCovered,
  buildTeacherBusyWindowsForDay,
  getProfilePeriodNumbers,
  getScheduleProfile,
  periodsToCoverageWindows,
  resolveTeacherScheduleProfileId,
  subtractCoverageWindows,
} from "@/lib/bell-schedules";
import { getDayOfWeek } from "@/lib/dates";
import type {
  CoverageWindow,
  Period,
  SemesterConfig,
  Teacher,
} from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { AssignmentConflictError, assignPeriodsToAbsence } from "@/lib/assignments";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

function getAbsenceCoverageWindows(params: {
  absenceCoverageWindows?: CoverageWindow[];
  absencePeriods: Period[];
  absenceTeacherId: string;
  teachersById: Map<string, Teacher>;
  semester: SemesterConfig;
}): CoverageWindow[] {
  if (Array.isArray(params.absenceCoverageWindows) && params.absenceCoverageWindows.length > 0) {
    return params.absenceCoverageWindows;
  }

  const absentTeacher = params.teachersById.get(params.absenceTeacherId);
  if (!absentTeacher) return [];

  const profileId = resolveTeacherScheduleProfileId(absentTeacher, params.semester);
  return periodsToCoverageWindows({
    semester: params.semester,
    profileId,
    periods: params.absencePeriods,
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  const absence = await getAbsence(id);
  if (!absence) {
    return NextResponse.json({ error: "Absence not found" }, { status: 404 });
  }

  const body = await request.json();
  const result = assignmentSchema.safeParse(body);

  if (!result.success) {
    return NextResponse.json(
      { error: "Validation failed", details: result.error.flatten() },
      { status: 400 }
    );
  }

  const subTeacher = await getTeacher(result.data.subTeacherId);
  if (!subTeacher) {
    return NextResponse.json(
      { error: "Substitute teacher not found" },
      { status: 404 }
    );
  }

  const selectedPeriods = result.data.periods as Period[];
  const selectedPeriodSet = new Set(selectedPeriods);

  const semester = await getSemester();
  const dayOfWeek = getDayOfWeek(absence.date);
  if (!dayOfWeek) {
    return NextResponse.json({ error: "Invalid absence date." }, { status: 400 });
  }

  const [teachers, allAbsences] = await Promise.all([getTeachers(), getAbsences()]);
  const teachersById = new Map(teachers.map((teacher) => [teacher.id, teacher]));

  const requiredWindows = getAbsenceCoverageWindows({
    absenceCoverageWindows: absence.coverageWindows,
    absencePeriods: absence.periods,
    absenceTeacherId: absence.teacherId,
    teachersById,
    semester,
  }).filter((window) => selectedPeriodSet.has(window.period));

  if (requiredWindows.length === 0) {
    return NextResponse.json(
      { error: "Could not resolve required coverage windows for selected periods." },
      { status: 400 }
    );
  }

  const subProfileId = resolveTeacherScheduleProfileId(subTeacher, semester);
  const subProfile = getScheduleProfile(semester, subProfileId);
  if (!subProfile) {
    return NextResponse.json(
      { error: `Missing schedule profile for substitute (${subProfileId}).` },
      { status: 400 }
    );
  }

  const sameDateAbsences = allAbsences.filter((item) => item.date === absence.date);
  const subTeacherAbsent = sameDateAbsences.some(
    (item) => item.id !== absence.id && item.teacherId === subTeacher.id
  );
  if (subTeacherAbsent) {
    return NextResponse.json(
      {
        error: `${subTeacher.name} is also absent on ${absence.date}.`,
        code: "sub-is-absent",
      },
      { status: 409 }
    );
  }

  const baseWindows = periodsToCoverageWindows({
    semester,
    profileId: subProfileId,
    periods: getProfilePeriodNumbers(subProfile),
  });
  const busyWindows = buildTeacherBusyWindowsForDay({
    teacher: subTeacher,
    semester,
    day: dayOfWeek,
  });

  const assignedWindows: CoverageWindow[] = [];
  sameDateAbsences.forEach((item) => {
    const itemWindows = getAbsenceCoverageWindows({
      absenceCoverageWindows: item.coverageWindows,
      absencePeriods: item.periods,
      absenceTeacherId: item.teacherId,
      teachersById,
      semester,
    });

    item.assignments.forEach((assignment) => {
      if (assignment.status === "cancelled") return;
      if (assignment.subTeacherId !== subTeacher.id) return;
      const assignedPeriodSet = new Set(assignment.periods);
      assignedWindows.push(
        ...itemWindows.filter((window) => assignedPeriodSet.has(window.period))
      );
    });
  });

  const availableWindows = subtractCoverageWindows(
    baseWindows,
    [...busyWindows, ...assignedWindows],
    subProfileId
  );

  if (!areCoverageWindowsFullyCovered(requiredWindows, availableWindows)) {
    return NextResponse.json(
      {
        error:
          "Selected substitute is not fully available for the required coverage window.",
        code: "sub-is-busy",
      },
      { status: 409 }
    );
  }

  try {
    // Helper keeps assignment row merge behavior; window-based checks above handle cross-profile conflicts.
    const assignmentResult = await assignPeriodsToAbsence(
      {
        absence,
        subTeacher: {
          ...subTeacher,
          schedule: [],
        },
        requestedPeriods: selectedPeriods,
        notificationMethod: result.data.notificationMethod,
      },
      {
        getAbsences: async () => [absence],
        createId: () => uuid(),
      }
    );

    const updatedAbsence = await updateAbsence(id, {
      assignments: assignmentResult.assignments,
    });

    if (!updatedAbsence) {
      return NextResponse.json(
        { error: "Absence not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(updatedAbsence);
  } catch (error) {
    if (error instanceof AssignmentConflictError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    return NextResponse.json(
      { error: "Failed to assign substitute" },
      { status: 500 }
    );
  }
}
