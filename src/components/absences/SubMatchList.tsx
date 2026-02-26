"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Absence, Period, PeriodRankedSubs, RankedSub } from "@/types";

interface Props {
  absence: Absence;
}

interface AggregatedTeacherRow {
  teacher: RankedSub["teacher"];
  periodMatches: Partial<
    Record<
      Period,
      {
        score: number;
        flags: string[];
        weekSubCount: number;
        semesterSubCount: number;
      }
    >
  >;
  coverageCount: number;
  combinedScore: number;
  weekSubCount: number;
  semesterSubCount: number;
}

export default function SubMatchList({ absence }: Props) {
  const router = useRouter();
  const [periodMatches, setPeriodMatches] = useState<PeriodRankedSubs[]>([]);
  const [loading, setLoading] = useState(true);
  const [assigningKey, setAssigningKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const uncoveredPeriods = useMemo(() => {
    const coveredPeriods = new Set(
      absence.assignments
        .filter((assignment) => assignment.status !== "cancelled")
        .flatMap((assignment) => assignment.periods)
    );
    return absence.periods.filter((period) => !coveredPeriods.has(period));
  }, [absence.assignments, absence.periods]);

  useEffect(() => {
    let cancelled = false;

    if (uncoveredPeriods.length === 0) {
      setPeriodMatches([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    fetch("/api/matching/by-period", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: absence.date,
        periods: uncoveredPeriods,
        subjectNeeded: absence.subjectNeeded,
        excludeTeacherId: absence.teacherId,
      }),
    })
      .then(async (res) => {
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as
            | { error?: string }
            | null;
          throw new Error(payload?.error || "Failed to load matching data.");
        }
        return (await res.json()) as PeriodRankedSubs[];
      })
      .then((result) => {
        if (cancelled) return;
        setPeriodMatches(result);
      })
      .catch((fetchError) => {
        if (cancelled) return;
        setPeriodMatches([]);
        setError(
          fetchError instanceof Error
            ? fetchError.message
            : "Failed to load substitute matches."
        );
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    absence.date,
    absence.subjectNeeded,
    absence.teacherId,
    absence.id,
    uncoveredPeriods,
  ]);

  const aggregatedRows = useMemo(() => {
    const byTeacher = new Map<string, AggregatedTeacherRow>();

    for (const periodMatch of periodMatches) {
      for (const candidate of periodMatch.candidates) {
        const existing = byTeacher.get(candidate.teacher.id);
        const periodData = {
          score: candidate.score,
          flags: candidate.flags,
          weekSubCount: candidate.weekSubCount,
          semesterSubCount: candidate.semesterSubCount,
        };

        if (!existing) {
          byTeacher.set(candidate.teacher.id, {
            teacher: candidate.teacher,
            periodMatches: {
              [periodMatch.period]: periodData,
            },
            coverageCount: 1,
            combinedScore: candidate.score,
            weekSubCount: candidate.weekSubCount,
            semesterSubCount: candidate.semesterSubCount,
          });
          continue;
        }

        if (!existing.periodMatches[periodMatch.period]) {
          existing.coverageCount += 1;
          existing.combinedScore += candidate.score;
        }
        existing.periodMatches[periodMatch.period] = periodData;
      }
    }

    return [...byTeacher.values()].sort((a, b) => {
      if (b.coverageCount !== a.coverageCount) {
        return b.coverageCount - a.coverageCount;
      }
      if (b.combinedScore !== a.combinedScore) {
        return b.combinedScore - a.combinedScore;
      }
      return a.teacher.name.localeCompare(b.teacher.name);
    });
  }, [periodMatches]);

  const noCandidatePeriods = useMemo(() => {
    const counts = new Map<number, number>();
    for (const periodMatch of periodMatches) {
      counts.set(periodMatch.period, periodMatch.candidates.length);
    }
    return uncoveredPeriods.filter((period) => (counts.get(period) ?? 0) === 0);
  }, [periodMatches, uncoveredPeriods]);

  async function assignSub(teacherId: string, period: Period) {
    const key = `${teacherId}:${period}`;
    setAssigningKey(key);
    setError(null);

    try {
      const res = await fetch(`/api/absences/${absence.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subTeacherId: teacherId,
          periods: [period],
          notificationMethod: [],
        }),
      });

      const payload = (await res.json().catch(() => null)) as
        | { error?: string }
        | null;

      if (res.ok) {
        await router.refresh();
        return;
      }

      setError(payload?.error || "Failed to assign substitute for that period.");
      await router.refresh();
    } finally {
      setAssigningKey(null);
    }
  }

  if (uncoveredPeriods.length === 0) {
    return (
      <div className="bg-green-50 border border-green-200 rounded-lg p-4">
        <p className="text-green-800 font-medium">
          All periods are covered!
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <h3 className="text-lg font-semibold text-gray-900">
          Available Substitutes by Period
        </h3>
        <span className="text-sm text-gray-500">
          Uncovered: {uncoveredPeriods.map((period) => `P${period}`).join(", ")}
        </span>
      </div>

      {error ? (
        <div className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {noCandidatePeriods.length > 0 ? (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800">
          No candidates for {noCandidatePeriods.map((period) => `P${period}`).join(", ")}.
        </div>
      ) : null}

      {loading ? (
        <div className="text-sm text-gray-500">Finding available subs...</div>
      ) : aggregatedRows.length === 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
          <p className="text-amber-800">
            No available substitutes found for these uncovered periods.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {aggregatedRows.map((row) => (
            <div
              key={row.teacher.id}
              className="bg-white border border-gray-200 rounded-lg p-4"
            >
              <div className="flex items-center gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-medium text-gray-900">
                      {row.teacher.name}
                    </span>
                    <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                      Covers {row.coverageCount}/{uncoveredPeriods.length}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500">
                    {row.teacher.email} | Subs this week: {row.weekSubCount} | This semester:{" "}
                    {row.semesterSubCount}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {uncoveredPeriods.map((period) => {
                  const periodMatch = row.periodMatches[period];
                  if (!periodMatch) {
                    return (
                      <span
                        key={`${row.teacher.id}:${period}:na`}
                        className="px-2.5 py-1 rounded border border-gray-200 bg-gray-50 text-xs text-gray-500"
                      >
                        P{period} unavailable
                      </span>
                    );
                  }

                  const key = `${row.teacher.id}:${period}`;
                  const isAssigning = assigningKey === key;

                  return (
                    <button
                      key={key}
                      onClick={() => assignSub(row.teacher.id, period)}
                      disabled={Boolean(assigningKey)}
                      className="px-3 py-1.5 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isAssigning ? "Assigning..." : `Assign P${period}`}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 text-xs text-gray-600 flex flex-wrap gap-2">
                {uncoveredPeriods.map((period) => {
                  const periodMatch = row.periodMatches[period];
                  if (!periodMatch) return null;

                  const flags =
                    periodMatch.flags.length > 0
                      ? ` [${periodMatch.flags.join(", ")}]`
                      : "";
                  return (
                    <span
                      key={`${row.teacher.id}:${period}:meta`}
                      className="px-2 py-0.5 bg-gray-100 rounded"
                    >
                      P{period}: score {periodMatch.score}
                      {flags}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
