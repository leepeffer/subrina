import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { getAbsences } from "@/lib/data";
import { formatDate } from "@/lib/dates";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import type { Absence } from "@/types";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function AbsencesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const isReadOnlyDemo = isDemoReadOnlyMode();

  const absences = await getAbsences();

  const sorted = [...absences].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if (a.teacherName !== b.teacherName) return a.teacherName.localeCompare(b.teacherName);
    return a.reportedAt.localeCompare(b.reportedAt);
  });

  const grouped = new Map<
    string,
    {
      teacherName: string;
      date: string;
      absences: Absence[];
    }
  >();

  sorted.forEach((absence) => {
    const key = `${absence.teacherId}:${absence.date}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.absences.push(absence);
      return;
    }
    grouped.set(key, {
      teacherName: absence.teacherName,
      date: absence.date,
      absences: [absence],
    });
  });

  const groupedRows = [...grouped.values()].sort((left, right) => {
    if (left.date !== right.date) return right.date.localeCompare(left.date);
    return left.teacherName.localeCompare(right.teacherName);
  });

  return (
    <AppShell>
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Absences</h1>
        {isReadOnlyDemo ? (
          <span className="text-sm text-gray-500">Read-only demo mode</span>
        ) : (
          <Link
            href="/absences/new"
            className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700"
          >
            <Plus size={16} />
            Report Absence
          </Link>
        )}
      </div>

      {groupedRows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-gray-500 mb-4">No absences reported yet.</p>
          {!isReadOnlyDemo ? (
            <Link
              href="/absences/new"
              className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700"
            >
              Report an Absence
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {groupedRows.map((group) => {
            const allPeriods = group.absences
              .flatMap((absence) => absence.periods)
              .sort((a, b) => a - b);
            const allCovered = group.absences.every((absence) => {
              const coveredPeriods = absence.assignments
                .filter((assignment) => assignment.status !== "cancelled")
                .flatMap((assignment) => assignment.periods);
              return absence.periods.every((period) => coveredPeriods.includes(period));
            });

            return (
              <details
                key={`${group.teacherName}-${group.date}`}
                className="bg-white rounded-xl border border-gray-200 p-4"
              >
                <summary className="list-none cursor-pointer">
                  <div className="flex items-center gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-medium text-gray-900">
                          {group.teacherName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-medium ${
                            allCovered
                              ? "bg-green-100 text-green-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {allCovered ? "Covered" : "Needs Coverage"}
                        </span>
                      </div>
                      <div className="text-sm text-gray-500">
                        {formatDate(group.date)} | Periods {allPeriods.join(", ")}
                      </div>
                    </div>
                    <span className="text-xs text-gray-500">
                      {group.absences.length} row{group.absences.length === 1 ? "" : "s"}
                    </span>
                  </div>
                </summary>

                <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
                  {group.absences
                    .sort((left, right) => left.periods[0] - right.periods[0])
                    .map((absence) => {
                      const coveredPeriods = absence.assignments
                        .filter((assignment) => assignment.status !== "cancelled")
                        .flatMap((assignment) => assignment.periods);
                      const covered = absence.periods.every((period) =>
                        coveredPeriods.includes(period)
                      );
                      return (
                        <Link
                          key={absence.id}
                          href={`/absences/${absence.id}`}
                          className="block rounded border border-gray-200 px-3 py-2 hover:bg-gray-50"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-sm text-gray-700">
                              <span className="font-medium">
                                P{absence.periods.join(", ")}
                              </span>{" "}
                              | {absence.subjectNeeded} | {absence.className}
                            </div>
                            <span
                              className={`text-xs font-medium ${
                                covered ? "text-green-700" : "text-red-700"
                              }`}
                            >
                              {covered ? "Covered" : "Needs coverage"}
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
    </AppShell>
  );
}
