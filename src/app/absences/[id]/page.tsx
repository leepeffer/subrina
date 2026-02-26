import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAbsence } from "@/lib/data";
import { formatDate } from "@/lib/dates";
import { getSessionUser } from "@/lib/auth";
import AppShell from "@/components/layout/AppShell";
import DeleteAbsenceButton from "@/components/absences/DeleteAbsenceButton";
import AbsenceCoverageManager from "@/components/absences/AbsenceCoverageManager";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";

export const dynamic = "force-dynamic";

export default async function AbsenceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const isReadOnlyDemo = isDemoReadOnlyMode();

  const { id } = await params;
  const absence = await getAbsence(id);
  if (!absence) notFound();

  const coveredPeriodSet = new Set(
    absence.assignments
      .filter((assignment) => assignment.status !== "cancelled")
      .flatMap((assignment) => assignment.periods)
  );
  const allCovered = absence.periods.every((period) =>
    coveredPeriodSet.has(period)
  );

  return (
    <AppShell>
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/absences" className="text-gray-400 hover:text-gray-600">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-900 flex-1">
          Absence: {absence.teacherName}
        </h1>
        {!isReadOnlyDemo ? (
          <DeleteAbsenceButton
            absenceId={absence.id}
            teacherName={absence.teacherName}
            dateLabel={formatDate(absence.date)}
          />
        ) : null}
        <span
          className={`px-3 py-1 rounded-full text-sm font-medium ${
            allCovered
              ? "bg-green-100 text-green-800"
              : "bg-red-100 text-red-800"
          }`}
        >
          {allCovered ? "Covered" : "Needs Coverage"}
        </span>
      </div>

      {/* Absence Info */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Date
            </p>
            <p className="text-sm font-medium text-gray-900">
              {formatDate(absence.date)}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Periods
            </p>
            <div className="flex gap-1">
              {absence.periods.map((p) => {
                const isCovered = coveredPeriodSet.has(p);
                return (
                  <span
                    key={p}
                    className={`px-2 py-0.5 rounded text-xs font-medium ${
                      isCovered
                        ? "bg-green-100 text-green-800"
                        : "bg-red-100 text-red-800"
                    }`}
                  >
                    P{p}
                  </span>
                );
              })}
            </div>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Subject
            </p>
            <p className="text-sm text-gray-900">{absence.subjectNeeded}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Class
            </p>
            <p className="text-sm text-gray-900">{absence.className}</p>
          </div>
          {absence.room && (
            <div>
              <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
                Room
              </p>
              <p className="text-sm text-gray-900">{absence.room}</p>
            </div>
          )}
        </div>
        {absence.notes && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Notes
            </p>
            <p className="text-sm text-gray-700">{absence.notes}</p>
          </div>
        )}
      </div>

      <AbsenceCoverageManager initialAbsence={absence} readOnly={isReadOnlyDemo} />
    </div>
    </AppShell>
  );
}
