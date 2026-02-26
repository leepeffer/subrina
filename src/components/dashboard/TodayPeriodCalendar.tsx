import Link from "next/link";
import type { TodayPeriodSummary } from "@/lib/dashboard-today";

interface TodayPeriodCalendarProps {
  periods: TodayPeriodSummary[];
  isNonSchoolDay: boolean;
  title: string;
  showLegend?: boolean;
  nonSchoolMessage: string;
}

function getRowStyles(status: TodayPeriodSummary["status"]) {
  if (status === "red") {
    return "bg-red-50 border-red-200";
  }
  if (status === "amber") {
    return "bg-amber-50 border-amber-200";
  }
  if (status === "green") {
    return "bg-green-50 border-green-200";
  }
  return "bg-gray-100 border-gray-200";
}

function getStatusTextColor(status: TodayPeriodSummary["status"]) {
  if (status === "red") return "text-red-700";
  if (status === "amber") return "text-amber-700";
  if (status === "green") return "text-green-700";
  return "text-gray-500";
}

export default function TodayPeriodCalendar({
  periods,
  isNonSchoolDay,
  title,
  showLegend = true,
  nonSchoolMessage,
}: TodayPeriodCalendarProps) {
  return (
    <section className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <p className="text-sm text-gray-500">
            Live coverage status for each class period
          </p>
        </div>
        {showLegend && (
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2 py-1 rounded bg-green-100 text-green-800">
              No absences
            </span>
            <span className="px-2 py-1 rounded bg-amber-100 text-amber-800">
              Covered absences
            </span>
            <span className="px-2 py-1 rounded bg-red-100 text-red-800">
              Needs coverage
            </span>
          </div>
        )}
      </div>

      {isNonSchoolDay && (
        <div className="mb-4 rounded-lg border border-gray-300 bg-gray-100 px-3 py-2 text-sm text-gray-700">
          {nonSchoolMessage}
        </div>
      )}

      <div className="space-y-2">
        {periods.map((period) => {
          const shownAbsences = period.absences.slice(0, 3);
          const remainingCount = period.absences.length - shownAbsences.length;

          return (
            <div
              key={period.period}
              className={`grid grid-cols-[120px_1fr] gap-2 rounded-lg border p-2 ${getRowStyles(
                period.status
              )}`}
            >
              <div className="rounded bg-white/70 border border-white/80 px-2 py-2">
                <div className="text-sm font-semibold text-gray-900">
                  {period.periodLabel}
                </div>
                {period.periodTime && (
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    {period.periodTime}
                  </div>
                )}
              </div>

              <div className="px-1 py-1">
                <div
                  className={`text-xs font-medium mb-1 ${getStatusTextColor(
                    period.status
                  )}`}
                >
                  {period.absenceCount} absence
                  {period.absenceCount === 1 ? "" : "s"} |{" "}
                  {period.uncoveredCount} uncovered
                </div>

                {isNonSchoolDay ? (
                  <p className="text-xs text-gray-500">No classes scheduled.</p>
                ) : period.absences.length === 0 ? (
                  <p className="text-xs text-gray-500">No absences</p>
                ) : (
                  <div className="space-y-1">
                    {shownAbsences.map((absence) => (
                      <Link
                        key={`${period.period}-${absence.id}`}
                        href={`/absences/${absence.id}`}
                        className="flex items-center gap-2 rounded px-2 py-1 bg-white/80 hover:bg-white text-xs transition-colors"
                      >
                        <span className="font-medium text-gray-900 truncate">
                          {absence.teacherName}
                        </span>
                        <span className="text-gray-500 truncate">
                          {absence.subjectNeeded}
                        </span>
                        <span
                          className={`ml-auto px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            absence.isCovered
                              ? "bg-green-100 text-green-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {absence.isCovered ? "Covered" : "Need Sub"}
                        </span>
                      </Link>
                    ))}
                    {remainingCount > 0 && (
                      <Link
                        href="/absences"
                        className="inline-block text-xs text-blue-700 hover:underline"
                      >
                        +{remainingCount} more
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
