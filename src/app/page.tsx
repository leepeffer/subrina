import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, Users, Plus } from "lucide-react";
import { getTeachers, getAbsences, getSemester } from "@/lib/data";
import { isSameSchoolWeek, today, formatDate } from "@/lib/dates";
import { addDays, format as formatDateFn, parseISO } from "date-fns";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import TodayPeriodCalendar from "@/components/dashboard/TodayPeriodCalendar";
import { buildTodayPeriodSummaries } from "@/lib/dashboard-today";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const isReadOnlyDemo = isDemoReadOnlyMode();

  const teachers = await getTeachers();
  const absences = await getAbsences();
  const todayStr = today();
  const tomorrowStr = formatDateFn(addDays(parseISO(todayStr), 1), "yyyy-MM-dd");
  let semester = null;

  try {
    semester = await getSemester();
  } catch {
    semester = null;
  }

  const todayAbsences = absences.filter((a) => a.date === todayStr);
  const tomorrowAbsences = absences.filter((a) => a.date === tomorrowStr);
  const todayUnassigned = todayAbsences.filter((a) => {
    const coveredPeriods = a.assignments
      .filter((asgn) => asgn.status !== "cancelled")
      .flatMap((asgn) => asgn.periods);
    return a.periods.some((p) => !coveredPeriods.includes(p));
  });

  const weekAbsences = absences.filter((a) =>
    isSameSchoolWeek(a.date, todayStr)
  );
  const todayPeriodData = buildTodayPeriodSummaries(
    todayAbsences,
    semester,
    todayStr
  );
  const tomorrowPeriodData = buildTodayPeriodSummaries(
    tomorrowAbsences,
    semester,
    tomorrowStr
  );

  return (
    <AppShell>
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
        <p className="text-sm text-gray-500">{formatDate(todayStr)}</p>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        {isReadOnlyDemo ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-5 opacity-70">
            <div className="flex items-center gap-3 mb-1">
              <Plus size={18} className="text-red-600" />
              <h2 className="font-semibold text-red-900">Report Absence</h2>
            </div>
            <p className="text-sm text-red-700">
              Disabled in read-only demo mode
            </p>
          </div>
        ) : (
          <Link
            href="/absences/new"
            className="bg-red-50 border border-red-200 rounded-xl p-5 hover:bg-red-100 transition-colors"
          >
            <div className="flex items-center gap-3 mb-1">
              <Plus size={18} className="text-red-600" />
              <h2 className="font-semibold text-red-900">Report Absence</h2>
            </div>
            <p className="text-sm text-red-700">Find substitutes quickly</p>
          </Link>
        )}
        <Link
          href="/absences"
          className="bg-amber-50 border border-amber-200 rounded-xl p-5 hover:bg-amber-100 transition-colors"
        >
          <div className="flex items-center gap-3 mb-1">
            <AlertCircle size={18} className="text-amber-600" />
            <h2 className="font-semibold text-amber-900">View Absences</h2>
          </div>
          <p className="text-sm text-amber-700">
            All absences and coverage status
          </p>
        </Link>
        <Link
          href="/teachers"
          className="bg-blue-50 border border-blue-200 rounded-xl p-5 hover:bg-blue-100 transition-colors"
        >
          <div className="flex items-center gap-3 mb-1">
            <Users size={18} className="text-blue-600" />
            <h2 className="font-semibold text-blue-900">
              Teachers ({teachers.length})
            </h2>
          </div>
          <p className="text-sm text-blue-700">
            Manage profiles and schedules
          </p>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
        <TodayPeriodCalendar
          title="Today by Period"
          periods={todayPeriodData.periods}
          isNonSchoolDay={todayPeriodData.isNonSchoolDay}
          nonSchoolMessage="No classes scheduled today."
        />
        <TodayPeriodCalendar
          title="Tomorrow by Period"
          periods={tomorrowPeriodData.periods}
          isNonSchoolDay={tomorrowPeriodData.isNonSchoolDay}
          nonSchoolMessage="No classes scheduled tomorrow."
          showLegend={false}
        />
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="bg-white rounded-xl border border-gray-200 p-4 text-center">
          <div className="text-2xl font-bold text-gray-900">
            {todayAbsences.length}
          </div>
          <div className="text-xs text-gray-500">Today&apos;s Absences</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 text-center">
          <div className={`text-2xl font-bold ${todayUnassigned.length > 0 ? "text-red-600" : "text-green-600"}`}>
            {todayUnassigned.length}
          </div>
          <div className="text-xs text-gray-500">Need Coverage</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 text-center">
          <div className="text-2xl font-bold text-gray-900">
            {weekAbsences.length}
          </div>
          <div className="text-xs text-gray-500">This Week</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 text-center">
          <div className="text-2xl font-bold text-gray-900">
            {absences.length}
          </div>
          <div className="text-xs text-gray-500">Total Semester</div>
        </div>
      </div>

      {/* Getting Started (only show if no teachers yet) */}
      {teachers.length === 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Getting Started
          </h2>
          <ol className="list-decimal list-inside space-y-2 text-sm text-gray-600">
            <li>
              <Link href="/settings" className="text-blue-600 hover:underline">
                Configure your semester
              </Link>{" "}
              dates and period schedule
            </li>
            {isReadOnlyDemo ? (
              <li>Teacher import and absence reporting are disabled in demo mode.</li>
            ) : (
              <>
                <li>
                  <Link
                    href="/teachers/import"
                    className="text-blue-600 hover:underline"
                  >
                    Import teachers
                  </Link>{" "}
                  from CSV/JSON or{" "}
                  <Link
                    href="/teachers/new"
                    className="text-blue-600 hover:underline"
                  >
                    add them manually
                  </Link>
                </li>
                <li>
                  <Link
                    href="/absences/new"
                    className="text-blue-600 hover:underline"
                  >
                    Report an absence
                  </Link>{" "}
                  to find available substitutes
                </li>
              </>
            )}
          </ol>
        </div>
      )}
    </div>
    </AppShell>
  );
}
