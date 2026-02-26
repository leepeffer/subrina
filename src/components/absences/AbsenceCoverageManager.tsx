"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { formatDate } from "@/lib/dates";
import {
  buildSubstituteInviteMessage,
  formatPeriodList,
} from "@/lib/substitute-message";
import type { Absence, Assignment, Period, PeriodRankedSubs, RankedSub } from "@/types";

interface Props {
  initialAbsence: Absence;
  readOnly?: boolean;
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
  weekSubCount: number;
  semesterSubCount: number;
}

interface ReassignContext {
  fromAssignmentId: string;
  fromTeacherName: string;
  period: Period;
}

function uniqueSortedPeriods(periods: Period[]): Period[] {
  return [...new Set(periods)].sort((a, b) => a - b) as Period[];
}

function sortAssignments(assignments: Assignment[]): Assignment[] {
  return [...assignments].sort((left, right) => {
    const leftFirst = Math.min(...left.periods);
    const rightFirst = Math.min(...right.periods);
    if (leftFirst !== rightFirst) return leftFirst - rightFirst;
    return left.subTeacherName.localeCompare(right.subTeacherName);
  });
}

function parseErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return fallback;
}

function extractAssignments(payload: unknown): Assignment[] | null {
  if (!payload || typeof payload !== "object") return null;

  const direct = (payload as { assignments?: unknown }).assignments;
  if (Array.isArray(direct)) return direct as Assignment[];

  const absence = (payload as { absence?: { assignments?: unknown } }).absence;
  if (absence && Array.isArray(absence.assignments)) {
    return absence.assignments as Assignment[];
  }

  return null;
}

export default function AbsenceCoverageManager({ initialAbsence, readOnly = false }: Props) {
  const [assignments, setAssignments] = useState<Assignment[]>(
    initialAbsence.assignments
  );
  const [periodMatches, setPeriodMatches] = useState<PeriodRankedSubs[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(true);
  const [actionLoadingKey, setActionLoadingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPeriods, setSelectedPeriods] = useState<Period[]>([]);
  const [reassignContext, setReassignContext] = useState<ReassignContext | null>(
    null
  );
  const [activeMessageAssignmentId, setActiveMessageAssignmentId] = useState<
    string | null
  >(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const copyStateResetTimeoutRef = useRef<number | null>(null);
  const messageDialogTitleId = useId();

  const absencePeriods = useMemo(
    () => uniqueSortedPeriods(initialAbsence.periods),
    [initialAbsence.periods]
  );

  const coveredPeriods = useMemo(() => {
    return new Set(
      assignments
        .filter((assignment) => assignment.status !== "cancelled")
        .flatMap((assignment) => assignment.periods)
    );
  }, [assignments]);

  const uncoveredPeriods = useMemo(() => {
    return absencePeriods.filter((period) => !coveredPeriods.has(period));
  }, [absencePeriods, coveredPeriods]);

  async function refreshMatches() {
    setMatchesLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/matching/by-period", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: initialAbsence.date,
          periods: absencePeriods,
          subjectNeeded: initialAbsence.subjectNeeded,
          excludeTeacherId: initialAbsence.teacherId,
        }),
      });

      const payload = (await res.json().catch(() => null)) as unknown;
      if (!res.ok) {
        throw new Error(parseErrorMessage(payload, "Failed to load matching data."));
      }

      setPeriodMatches(Array.isArray(payload) ? (payload as PeriodRankedSubs[]) : []);
    } catch (fetchError) {
      setPeriodMatches([]);
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Failed to load substitute matches."
      );
    } finally {
      setMatchesLoading(false);
    }
  }

  useEffect(() => {
    void refreshMatches();
    // Intentionally fetch once and keep suggestions visible until manual refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAbsence.id]);

  useEffect(() => {
    if (reassignContext) {
      setSelectedPeriods([reassignContext.period]);
      return;
    }

    setSelectedPeriods((current) => {
      const filtered = current.filter((period) => uncoveredPeriods.includes(period));
      if (filtered.length > 0) return filtered as Period[];
      return uncoveredPeriods;
    });
  }, [reassignContext, uncoveredPeriods]);

  useEffect(() => {
    return () => {
      if (copyStateResetTimeoutRef.current) {
        clearTimeout(copyStateResetTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeMessageAssignmentId) return;
    if (assignments.some((assignment) => assignment.id === activeMessageAssignmentId)) {
      return;
    }
    setActiveMessageAssignmentId(null);
    setDraftMessage("");
    setCopyState("idle");
    if (copyStateResetTimeoutRef.current) {
      clearTimeout(copyStateResetTimeoutRef.current);
      copyStateResetTimeoutRef.current = null;
    }
  }, [activeMessageAssignmentId, assignments]);

  const contextPeriods = useMemo(
    () => (reassignContext ? [reassignContext.period] : uncoveredPeriods),
    [reassignContext, uncoveredPeriods]
  );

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
            weekSubCount: candidate.weekSubCount,
            semesterSubCount: candidate.semesterSubCount,
          });
          continue;
        }

        existing.periodMatches[periodMatch.period] = periodData;
      }
    }

    return [...byTeacher.values()].sort((left, right) => {
      const leftCoverage = contextPeriods.filter(
        (period) => left.periodMatches[period]
      ).length;
      const rightCoverage = contextPeriods.filter(
        (period) => right.periodMatches[period]
      ).length;
      if (rightCoverage !== leftCoverage) return rightCoverage - leftCoverage;

      const leftScore = contextPeriods.reduce(
        (sum, period) => sum + (left.periodMatches[period]?.score ?? 0),
        0
      );
      const rightScore = contextPeriods.reduce(
        (sum, period) => sum + (right.periodMatches[period]?.score ?? 0),
        0
      );
      if (rightScore !== leftScore) return rightScore - leftScore;

      return left.teacher.name.localeCompare(right.teacher.name);
    });
  }, [contextPeriods, periodMatches]);

  const noCandidatePeriods = useMemo(() => {
    const counts = new Map<number, number>();
    for (const periodMatch of periodMatches) {
      counts.set(periodMatch.period, periodMatch.candidates.length);
    }
    return contextPeriods.filter((period) => (counts.get(period) ?? 0) === 0);
  }, [contextPeriods, periodMatches]);

  const activeMessageAssignment = useMemo(
    () =>
      activeMessageAssignmentId
        ? assignments.find((assignment) => assignment.id === activeMessageAssignmentId) ??
          null
        : null,
    [activeMessageAssignmentId, assignments]
  );

  const activeMessageSubtitle = useMemo(() => {
    if (!activeMessageAssignment) return "";
    return `${activeMessageAssignment.subTeacherName} • ${formatDate(initialAbsence.date)} • ${formatPeriodList(activeMessageAssignment.periods)}`;
  }, [activeMessageAssignment, initialAbsence.date]);

  useEffect(() => {
    if (!activeMessageAssignment) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setActiveMessageAssignmentId(null);
      setCopyState("idle");
      if (copyStateResetTimeoutRef.current) {
        clearTimeout(copyStateResetTimeoutRef.current);
        copyStateResetTimeoutRef.current = null;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeMessageAssignment]);

  function toggleSelectedPeriod(period: Period) {
    if (readOnly) return;
    if (reassignContext) return;

    setSelectedPeriods((current) => {
      if (current.includes(period)) {
        return current.filter((value) => value !== period) as Period[];
      }
      return uniqueSortedPeriods([...current, period]);
    });
  }

  function eligiblePeriodsForRow(row: AggregatedTeacherRow): Period[] {
    if (reassignContext) {
      return row.periodMatches[reassignContext.period]
        ? [reassignContext.period]
        : [];
    }

    return selectedPeriods.filter(
      (period) => uncoveredPeriods.includes(period) && Boolean(row.periodMatches[period])
    ) as Period[];
  }

  async function assignToTeacher(
    row: AggregatedTeacherRow,
    periods: Period[]
  ) {
    if (readOnly) return;
    if (periods.length === 0) return;

    const key = reassignContext
      ? `reassign:${row.teacher.id}:${periods[0]}`
      : `assign:${row.teacher.id}:${periods.join(",")}`;

    setActionLoadingKey(key);
    setError(null);

    try {
      const url = reassignContext
        ? `/api/absences/${initialAbsence.id}/assignments/reassign`
        : `/api/absences/${initialAbsence.id}/assign`;

      const body = reassignContext
        ? {
            fromAssignmentId: reassignContext.fromAssignmentId,
            period: reassignContext.period,
            toSubTeacherId: row.teacher.id,
            notificationMethod: [],
          }
        : {
            subTeacherId: row.teacher.id,
            periods,
            notificationMethod: [],
          };

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const payload = (await res.json().catch(() => null)) as unknown;
      if (!res.ok) {
        setError(
          parseErrorMessage(payload, "Failed to update assignment.")
        );
        return;
      }

      const nextAssignments = extractAssignments(payload);
      if (nextAssignments) {
        setAssignments(sortAssignments(nextAssignments));
      }

      if (reassignContext) {
        setReassignContext(null);
      }
    } finally {
      setActionLoadingKey(null);
    }
  }

  async function removeAssignment(assignmentId: string, periods?: Period[]) {
    if (readOnly) return;
    const key = periods?.length
      ? `remove:${assignmentId}:${periods.join(",")}`
      : `remove-all:${assignmentId}`;

    setActionLoadingKey(key);
    setError(null);

    try {
      const res = await fetch(`/api/absences/${initialAbsence.id}/assignments/remove`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignmentId,
          ...(periods ? { periods } : {}),
        }),
      });

      const payload = (await res.json().catch(() => null)) as unknown;
      if (!res.ok) {
        setError(
          parseErrorMessage(payload, "Failed to remove assignment.")
        );
        return;
      }

      const nextAssignments = extractAssignments(payload);
      if (nextAssignments) {
        setAssignments(sortAssignments(nextAssignments));
      }

      if (reassignContext?.fromAssignmentId === assignmentId) {
        setReassignContext(null);
      }
    } finally {
      setActionLoadingKey(null);
    }
  }

  function openMessagePreview(assignment: Assignment) {
    setActiveMessageAssignmentId(assignment.id);
    setDraftMessage(
      buildSubstituteInviteMessage({
        absence: initialAbsence,
        assignment,
      })
    );
    setCopyState("idle");
    if (copyStateResetTimeoutRef.current) {
      clearTimeout(copyStateResetTimeoutRef.current);
      copyStateResetTimeoutRef.current = null;
    }
  }

  function closeMessagePreview() {
    setActiveMessageAssignmentId(null);
    setCopyState("idle");
    if (copyStateResetTimeoutRef.current) {
      clearTimeout(copyStateResetTimeoutRef.current);
      copyStateResetTimeoutRef.current = null;
    }
  }

  async function copyDraftMessage() {
    try {
      await navigator.clipboard.writeText(draftMessage);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    } finally {
      if (copyStateResetTimeoutRef.current) {
        clearTimeout(copyStateResetTimeoutRef.current);
      }
      copyStateResetTimeoutRef.current = window.setTimeout(() => {
        setCopyState("idle");
      }, 2000);
    }
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Assigned Substitutes</h2>
        {readOnly ? (
          <p className="mb-3 text-sm text-gray-500">
            Assignment actions are disabled in read-only demo mode.
          </p>
        ) : null}
        {assignments.length === 0 ? (
          <p className="text-sm text-gray-500">No substitutes assigned yet.</p>
        ) : (
          <div className="space-y-3">
            {sortAssignments(assignments).map((assignment) => (
              <div key={assignment.id} className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                <div className="flex items-start gap-3">
                  <div className="flex-1">
                    <div className="font-medium text-gray-900">{assignment.subTeacherName}</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {uniqueSortedPeriods(assignment.periods).map((period) => {
                        const isReassigning =
                          reassignContext?.fromAssignmentId === assignment.id &&
                          reassignContext.period === period;
                        const removeKey = `remove:${assignment.id}:${period}`;

                        return (
                          <div
                            key={`${assignment.id}-${period}`}
                            className={`inline-flex items-center gap-2 rounded border px-2 py-1 text-xs ${
                              coveredPeriods.has(period)
                                ? "bg-green-50 border-green-200 text-green-800"
                                : "bg-gray-50 border-gray-200 text-gray-700"
                            }`}
                          >
                            <span className="font-medium">P{period}</span>
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() =>
                                setReassignContext({
                                  fromAssignmentId: assignment.id,
                                  fromTeacherName: assignment.subTeacherName,
                                  period,
                                })
                              }
                              className={`underline ${isReassigning ? "text-blue-700" : "text-blue-600"}`}
                            >
                              Reassign
                            </button>
                            <button
                              type="button"
                              disabled={readOnly || actionLoadingKey === removeKey}
                              onClick={() => removeAssignment(assignment.id, [period])}
                              className="underline text-red-600 disabled:opacity-50"
                            >
                              Remove
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openMessagePreview(assignment)}
                      className="text-xs text-blue-600 underline"
                    >
                      Generate a message
                    </button>
                    <button
                      type="button"
                      disabled={readOnly || actionLoadingKey === `remove-all:${assignment.id}`}
                      onClick={() => removeAssignment(assignment.id)}
                      className="text-xs text-red-600 underline disabled:opacity-50"
                    >
                      Delete assignment
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">
              Available Substitutes by Period
            </h3>
            <p className="text-sm text-gray-500">
              {reassignContext
                ? `Reassigning P${reassignContext.period} from ${reassignContext.fromTeacherName}`
                : `Uncovered: ${
                    uncoveredPeriods.length > 0
                      ? uncoveredPeriods.map((period) => `P${period}`).join(", ")
                      : "None"
                  }`}
            </p>
          </div>
          <button
            type="button"
            onClick={refreshMatches}
            disabled={matchesLoading}
            className="px-3 py-1.5 rounded border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {matchesLoading ? "Refreshing..." : "Refresh matches"}
          </button>
        </div>

        {reassignContext ? (
          <div className="mb-4 bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800 flex items-center justify-between gap-3">
            <span>
              Pick a new substitute for P{reassignContext.period}, or cancel reassignment.
            </span>
            <button
              type="button"
              onClick={() => setReassignContext(null)}
              className="underline text-blue-700"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="mb-4">
            <p className="text-sm text-gray-700 mb-2">Selected periods for bulk assignment:</p>
            <div className="flex flex-wrap gap-2">
              {uncoveredPeriods.map((period) => {
                const selected = selectedPeriods.includes(period);
                return (
              <button
                key={`selected-period-${period}`}
                type="button"
                disabled={readOnly}
                onClick={() => toggleSelectedPeriod(period)}
                className={`px-2.5 py-1 rounded border text-xs font-medium ${
                      selected
                        ? "bg-blue-100 text-blue-800 border-blue-300"
                        : "bg-gray-100 text-gray-700 border-gray-200"
                    }`}
                  >
                    P{period}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {noCandidatePeriods.length > 0 ? (
          <div className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-800">
            No candidates for {noCandidatePeriods.map((period) => `P${period}`).join(", ")}.
          </div>
        ) : null}

        {matchesLoading ? (
          <div className="text-sm text-gray-500">Finding available subs...</div>
        ) : aggregatedRows.length === 0 ? (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
            <p className="text-amber-800">No available substitutes found.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {aggregatedRows.map((row) => {
              const eligiblePeriods = eligiblePeriodsForRow(row);
              const actionKey = reassignContext
                ? `reassign:${row.teacher.id}:${eligiblePeriods[0] ?? "none"}`
                : `assign:${row.teacher.id}:${eligiblePeriods.join(",")}`;
              const selectedSummary = eligiblePeriods.map((period) => `P${period}`).join(", ");

              return (
                <div key={row.teacher.id} className="bg-white border border-gray-200 rounded-lg p-4">
                  <div className="flex items-center gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-medium text-gray-900">{row.teacher.name}</span>
                        <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                          {contextPeriods.filter((period) => row.periodMatches[period]).length}/
                          {contextPeriods.length} in scope
                        </span>
                      </div>
                      <div className="text-xs text-gray-500">
                        {row.teacher.email} | Subs this week: {row.weekSubCount} | This semester: {" "}
                        {row.semesterSubCount}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => assignToTeacher(row, eligiblePeriods)}
                      disabled={
                        readOnly ||
                        eligiblePeriods.length === 0 ||
                        actionLoadingKey === actionKey
                      }
                      className="px-3 py-1.5 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                    >
                      {actionLoadingKey === actionKey
                        ? "Saving..."
                        : reassignContext
                        ? `Reassign P${reassignContext.period}`
                        : `Assign selected (${eligiblePeriods.length})`}
                    </button>
                  </div>

                  <div className="mt-3 text-xs text-gray-600 flex flex-wrap gap-2">
                    {selectedSummary ? (
                      <span className="px-2 py-0.5 bg-green-50 text-green-700 rounded border border-green-200">
                        Eligible now: {selectedSummary}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded border border-gray-200">
                        No eligible selected periods
                      </span>
                    )}

                    {contextPeriods.map((period) => {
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
              );
            })}
          </div>
        )}
      </div>

      {activeMessageAssignment ? (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={closeMessagePreview}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={messageDialogTitleId}
            className="w-full max-w-xl bg-white rounded-xl border border-gray-200 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-200">
              <h4 id={messageDialogTitleId} className="text-lg font-semibold text-gray-900">
                Message preview
              </h4>
              <p className="mt-1 text-sm text-gray-500">{activeMessageSubtitle}</p>
            </div>

            <div className="p-5">
              <textarea
                value={draftMessage}
                onChange={(event) => {
                  setDraftMessage(event.target.value);
                  if (copyState !== "idle") setCopyState("idle");
                }}
                rows={12}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="px-5 py-4 border-t border-gray-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeMessagePreview}
                className="px-3 py-1.5 rounded border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void copyDraftMessage()}
                className="px-3 py-1.5 rounded bg-blue-600 text-sm text-white font-medium hover:bg-blue-700"
              >
                {copyState === "copied"
                  ? "Copied"
                  : copyState === "error"
                  ? "Copy failed"
                  : "Copy"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
