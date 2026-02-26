import { NextResponse } from "next/server";
import { getTeachers, getAbsences } from "@/lib/data";
import { isSameSchoolWeek, today } from "@/lib/dates";
import { verifyApiRequest } from "@/lib/api-auth";

export async function GET() {
  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const teachers = await getTeachers();
  const absences = await getAbsences();
  const todayStr = today();

  // Today's absences
  const todayAbsences = absences.filter((a) => a.date === todayStr);
  const todayUnassigned = todayAbsences.filter((a) => {
    const coveredPeriods = a.assignments
      .filter((asgn) => asgn.status !== "cancelled")
      .flatMap((asgn) => asgn.periods);
    return a.periods.some((p) => !coveredPeriods.includes(p));
  });

  // This week's stats per teacher
  const weekAbsences = absences.filter((a) =>
    isSameSchoolWeek(a.date, todayStr)
  );
  const teacherWeekStats = new Map<
    string,
    { name: string; count: number }
  >();
  for (const absence of weekAbsences) {
    for (const assignment of absence.assignments) {
      if (assignment.status !== "cancelled") {
        const current = teacherWeekStats.get(assignment.subTeacherId) ?? {
          name: assignment.subTeacherName,
          count: 0,
        };
        current.count += assignment.periods.length;
        teacherWeekStats.set(assignment.subTeacherId, current);
      }
    }
  }

  // Semester-wide stats
  const teacherSemesterStats = new Map<
    string,
    { name: string; count: number }
  >();
  for (const absence of absences) {
    for (const assignment of absence.assignments) {
      if (assignment.status !== "cancelled") {
        const current = teacherSemesterStats.get(assignment.subTeacherId) ?? {
          name: assignment.subTeacherName,
          count: 0,
        };
        current.count += assignment.periods.length;
        teacherSemesterStats.set(assignment.subTeacherId, current);
      }
    }
  }

  return NextResponse.json({
    today: {
      totalAbsences: todayAbsences.length,
      unassigned: todayUnassigned.length,
      absences: todayAbsences,
    },
    week: {
      topSubs: Array.from(teacherWeekStats.entries())
        .map(([id, data]) => ({ id, ...data }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
    },
    semester: {
      totalAbsences: absences.length,
      totalTeachers: teachers.length,
      topSubs: Array.from(teacherSemesterStats.entries())
        .map(([id, data]) => ({ id, ...data }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
    },
  });
}
