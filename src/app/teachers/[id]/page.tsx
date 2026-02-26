import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Pencil, ArrowLeft } from "lucide-react";
import { getAbsences, getSemester, getTeacher } from "@/lib/data";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import ScheduleGridReadOnly from "@/components/teachers/ScheduleGridReadOnly";
import DeleteTeacherButton from "@/components/teachers/DeleteTeacherButton";
import { cleanTeacherNotesForDisplay } from "@/lib/teacher-notes";
import { TEACHER_TYPE_LABELS } from "@/lib/teacher-types";
import {
  getProfilePeriodNumbers,
  getTeacherScheduleProfile,
  resolveTeacherScheduleProfileId,
} from "@/lib/bell-schedules";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function TeacherDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const isReadOnlyDemo = isDemoReadOnlyMode();

  const { id } = await params;
  const teacher = await getTeacher(id);
  if (!teacher) notFound();
  const semester = await getSemester();
  const teacherProfileId = resolveTeacherScheduleProfileId(teacher, semester);
  const teacherProfile = getTeacherScheduleProfile(teacher, semester);
  const displayNotes = cleanTeacherNotesForDisplay(teacher.notes);
  const absences = await getAbsences();
  const subHistory = absences
    .flatMap((absence) =>
      absence.assignments
        .filter(
          (assignment) =>
            assignment.subTeacherId === teacher.id &&
            assignment.status !== "cancelled"
        )
        .map((assignment) => ({
          absenceId: absence.id,
          date: absence.date,
          absentTeacherName: absence.teacherName,
          subjectNeeded: absence.subjectNeeded,
          periods: assignment.periods,
          status: assignment.status,
          eventAt:
            assignment.confirmedAt ??
            assignment.notifiedAt ??
            absence.updatedAt,
        }))
    )
    .sort((left, right) => {
      if (left.date !== right.date) return right.date.localeCompare(left.date);
      return right.eventAt.localeCompare(left.eventAt);
    })
    .slice(0, 10);

  return (
    <AppShell>
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-6">
        <Link
          href="/teachers"
          className="text-gray-400 hover:text-gray-600"
        >
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-900 flex-1">
          {teacher.name}
        </h1>
        {!isReadOnlyDemo ? (
          <>
            <Link
              href={`/teachers/${teacher.id}/edit`}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
            >
              <Pencil size={14} />
              Edit
            </Link>
            <DeleteTeacherButton teacherId={teacher.id} teacherName={teacher.name} />
          </>
        ) : null}
      </div>

      {/* Info Grid */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Email
            </p>
            <p className="text-sm text-gray-900">{teacher.email}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Nickname
            </p>
            <p className="text-sm text-gray-900">
              {teacher.nickname || "None"}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Phone
            </p>
            <p className="text-sm text-gray-900">{teacher.phone}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Type
            </p>
            <p className="text-sm text-gray-900">
              {TEACHER_TYPE_LABELS[teacher.teacherType]}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Schedule Profile
            </p>
            <p className="text-sm text-gray-900">{teacherProfileId}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Max Subs/Week
            </p>
            <p className="text-sm text-gray-900">{teacher.maxSubsPerWeek}</p>
          </div>
          <div className="col-span-2">
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Cannot Sub
              </p>
            {teacher.subjects.length === 0 ? (
              <p className="text-sm text-gray-600">Can sub all subjects</p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {teacher.subjects.map((subject) => (
                  <span
                    key={subject}
                    className="px-2 py-0.5 bg-red-50 text-red-700 rounded text-xs"
                  >
                    {subject}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        {displayNotes && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Notes
            </p>
            <p className="text-sm text-gray-700 whitespace-pre-line">{displayNotes}</p>
          </div>
        )}
      </div>

      {/* Schedule */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Weekly Schedule
        </h2>
        <ScheduleGridReadOnly
          schedule={teacher.schedule}
          periodNumbers={getProfilePeriodNumbers(teacherProfile)}
          periodLabels={teacherProfile.periodLabels}
          periodTimes={teacherProfile.periodTimes}
        />
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6 mt-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Sub History</h2>
        {subHistory.length === 0 ? (
          <p className="text-sm text-gray-500">
            No substitute history yet for this teacher.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-3 font-medium text-gray-600">
                    Date
                  </th>
                  <th className="text-left py-2 pr-3 font-medium text-gray-600">
                    Absent Teacher
                  </th>
                  <th className="text-left py-2 pr-3 font-medium text-gray-600">
                    Subject
                  </th>
                  <th className="text-left py-2 pr-3 font-medium text-gray-600">
                    Periods
                  </th>
                  <th className="text-left py-2 pr-3 font-medium text-gray-600">
                    Status
                  </th>
                  <th className="text-left py-2 pr-0 font-medium text-gray-600">
                    Absence
                  </th>
                </tr>
              </thead>
              <tbody>
                {subHistory.map((item) => (
                  <tr
                    key={`${item.absenceId}-${item.periods.join("-")}-${item.eventAt}`}
                    className="border-b border-gray-100"
                  >
                    <td className="py-2 pr-3 text-gray-700">{item.date}</td>
                    <td className="py-2 pr-3 text-gray-700">
                      {item.absentTeacherName}
                    </td>
                    <td className="py-2 pr-3 text-gray-700">
                      {item.subjectNeeded}
                    </td>
                    <td className="py-2 pr-3 text-gray-700">
                      {item.periods.join(", ")}
                    </td>
                    <td className="py-2 pr-3 text-gray-700 capitalize">
                      {item.status}
                    </td>
                    <td className="py-2 pr-0">
                      <Link
                        href={`/absences/${item.absenceId}`}
                        className="text-blue-600 hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
    </AppShell>
  );
}
