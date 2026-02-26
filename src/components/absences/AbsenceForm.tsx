"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { format, isAfter, isValid, parseISO } from "date-fns";
import { useRouter } from "next/navigation";
import {
  expandSchoolDatesInRange,
  filterTeachersByPrefix,
  formatPeriodTimeCompact,
} from "@/lib/absence-form-utils";
import { getTeacherScheduleProfile } from "@/lib/bell-schedules";
import { getSubRequiredScheduleEntriesForDate } from "@/lib/schedule";
import { DEFAULT_SUBJECTS } from "@/lib/constants";
import type { Period, ScheduleEntry, SemesterConfig, Teacher } from "@/types";
import DateRangePicker from "./DateRangePicker";

interface PeriodOverrideState {
  enabled: boolean;
  className: string;
  subjectNeeded: string;
}

interface ReportResponse {
  created: number;
  replaced: number;
  skipped: Array<{ date: string; period: number; reason: string }>;
  warnings: string[];
  totalDates: number;
}

function arrayEquals(left: number[], right: number[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function formatDateLabel(value: string): string {
  const parsed = parseISO(value);
  if (!isValid(parsed)) return value;
  return format(parsed, "EEE, MMM d, yyyy");
}

function uniqueSortedPeriods(periods: Period[]): Period[] {
  return [...new Set(periods)].sort((a, b) => a - b) as Period[];
}

export default function AbsenceForm() {
  const router = useRouter();
  const teacherBlurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [semester, setSemester] = useState<SemesterConfig | null>(null);
  const [subjectCatalog, setSubjectCatalog] = useState<string[]>(DEFAULT_SUBJECTS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [teacherId, setTeacherId] = useState("");
  const [teacherQuery, setTeacherQuery] = useState("");
  const [isTeacherListOpen, setIsTeacherListOpen] = useState(false);
  const [highlightedTeacherIndex, setHighlightedTeacherIndex] = useState(0);

  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return d.toISOString().split("T")[0];
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    return d.toISOString().split("T")[0];
  });
  const [selectedPeriods, setSelectedPeriods] = useState<Period[]>([]);
  const [manualSelectedPeriods, setManualSelectedPeriods] = useState<Period[]>([]);
  const [isAllDay, setIsAllDay] = useState(false);
  const [notes, setNotes] = useState("");
  const [periodOverrides, setPeriodOverrides] = useState<
    Record<number, PeriodOverrideState>
  >({});

  useEffect(() => {
    let isMounted = true;

    fetch("/api/teachers")
      .then((res) => res.json())
      .then((data) => {
        if (isMounted) setTeachers(Array.isArray(data) ? data : []);
      });

    fetch("/api/semester")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (isMounted) setSemester(data);
      })
      .catch(() => {
        if (isMounted) setSemester(null);
      });

    fetch("/api/settings/subjects")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!isMounted) return;
        const subjects = Array.isArray(data?.subjects)
          ? data.subjects.filter((subject: unknown): subject is string => typeof subject === "string")
          : [];
        if (subjects.length > 0) {
          setSubjectCatalog(subjects);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setSubjectCatalog(DEFAULT_SUBJECTS);
      });

    return () => {
      isMounted = false;
      if (teacherBlurTimeoutRef.current) {
        clearTimeout(teacherBlurTimeoutRef.current);
      }
    };
  }, []);

  const selectedTeacher = useMemo(
    () => teachers.find((teacher) => teacher.id === teacherId),
    [teacherId, teachers]
  );

  const defaultProfile = useMemo(() => {
    return semester?.scheduleProfiles?.find((profile) => profile.id === "secondary");
  }, [semester]);

  const activeProfile = useMemo(() => {
    if (!semester) return defaultProfile ?? null;
    if (!selectedTeacher) return defaultProfile ?? null;
    return getTeacherScheduleProfile(selectedTeacher, semester);
  }, [defaultProfile, selectedTeacher, semester]);

  const availablePeriods = useMemo(() => {
    if (activeProfile) {
      return activeProfile.periodTimes.map((_, index) => (index + 1) as Period);
    }
    const maxPeriods = Math.max(1, Math.min(24, semester?.periodsPerDay ?? 8));
    return Array.from({ length: maxPeriods }, (_, index) => (index + 1) as Period);
  }, [activeProfile, semester]);

  const filteredTeachers = useMemo(
    () => filterTeachersByPrefix(teachers, teacherQuery),
    [teacherQuery, teachers]
  );

  const selectedSchoolDates = useMemo(
    () => expandSchoolDatesInRange(startDate, endDate, semester),
    [endDate, semester, startDate]
  );

  const firstSelectedSchoolDate = selectedSchoolDates[0] ?? "";

  const firstDateSubRequiredEntries = useMemo(() => {
    if (!selectedTeacher || !firstSelectedSchoolDate) return [];
    return getSubRequiredScheduleEntriesForDate({
      teacher: selectedTeacher,
      date: firstSelectedSchoolDate,
    });
  }, [firstSelectedSchoolDate, selectedTeacher]);

  const firstDateEntryByPeriod = useMemo(() => {
    const byPeriod = new Map<number, ScheduleEntry>();
    const duplicatePeriods = new Set<number>();

    for (const entry of firstDateSubRequiredEntries) {
      if (byPeriod.has(entry.period)) {
        duplicatePeriods.add(entry.period);
        continue;
      }
      byPeriod.set(entry.period, entry);
    }

    return {
      byPeriod,
      duplicatePeriods: [...duplicatePeriods].sort((a, b) => a - b) as Period[],
    };
  }, [firstDateSubRequiredEntries]);

  const subRequiredPeriodsFirstDate = useMemo(
    () =>
      uniqueSortedPeriods(
        [...firstDateEntryByPeriod.byPeriod.keys()].filter((period) =>
          availablePeriods.includes(period as Period)
        ) as Period[]
      ),
    [availablePeriods, firstDateEntryByPeriod.byPeriod]
  );

  const previewPeriods = useMemo(() => {
    if (isAllDay) return subRequiredPeriodsFirstDate;
    return selectedPeriods;
  }, [isAllDay, selectedPeriods, subRequiredPeriodsFirstDate]);

  const previewRows = useMemo(() => {
    return previewPeriods.map((period) => {
      const entry = firstDateEntryByPeriod.byPeriod.get(period);
      const override = periodOverrides[period];

      const className = override?.enabled
        ? override.className
        : (entry?.className ?? "");
      const subjectNeeded = override?.enabled
        ? override.subjectNeeded
        : (entry?.subject ?? "");

      return {
        period,
        entry,
        override: override ?? {
          enabled: false,
          className: entry?.className ?? "",
          subjectNeeded: entry?.subject ?? "",
        },
        className,
        subjectNeeded,
      };
    });
  }, [firstDateEntryByPeriod.byPeriod, periodOverrides, previewPeriods]);

  const dateRangeLabel = useMemo(() => {
    const parsedStart = parseISO(startDate);
    const parsedEnd = parseISO(endDate);

    if (!isValid(parsedStart) || !isValid(parsedEnd)) return "Select date range";

    const normalized = isAfter(parsedStart, parsedEnd)
      ? { start: endDate, end: startDate }
      : { start: startDate, end: endDate };

    if (normalized.start === normalized.end) {
      return formatDateLabel(normalized.start);
    }

    return `${formatDateLabel(normalized.start)} - ${formatDateLabel(normalized.end)}`;
  }, [endDate, startDate]);

  useEffect(() => {
    if (!selectedTeacher || !firstSelectedSchoolDate) return;
    if (subRequiredPeriodsFirstDate.length > 0) {
      const periodDefaults = subRequiredPeriodsFirstDate;

      if (!isAllDay) {
        setSelectedPeriods(periodDefaults);
        setManualSelectedPeriods(periodDefaults);
      }
    } else if (!isAllDay) {
      setSelectedPeriods([]);
      setManualSelectedPeriods([]);
    }
  }, [firstSelectedSchoolDate, isAllDay, selectedTeacher, subRequiredPeriodsFirstDate]);

  useEffect(() => {
    setPeriodOverrides({});
  }, [teacherId, firstSelectedSchoolDate]);

  useEffect(() => {
    const trimmedManual = manualSelectedPeriods.filter((period) =>
      availablePeriods.includes(period)
    ) as Period[];
    if (!arrayEquals(trimmedManual, manualSelectedPeriods)) {
      setManualSelectedPeriods(trimmedManual);
    }

    if (isAllDay) {
      if (!arrayEquals(selectedPeriods, subRequiredPeriodsFirstDate)) {
        setSelectedPeriods(subRequiredPeriodsFirstDate);
      }
      return;
    }

    const trimmedSelected = selectedPeriods.filter((period) =>
      availablePeriods.includes(period)
    ) as Period[];
    if (!arrayEquals(trimmedSelected, selectedPeriods)) {
      setSelectedPeriods(trimmedSelected);
    }
  }, [
    availablePeriods,
    isAllDay,
    manualSelectedPeriods,
    selectedPeriods,
    subRequiredPeriodsFirstDate,
  ]);

  useEffect(() => {
    const selectedSet = new Set(previewPeriods);
    setPeriodOverrides((current) => {
      const next: Record<number, PeriodOverrideState> = {};
      Object.entries(current).forEach(([periodKey, value]) => {
        const period = Number(periodKey);
        if (!selectedSet.has(period as Period)) return;
        next[period] = value;
      });
      return next;
    });
  }, [previewPeriods]);

  function selectTeacher(teacher: Pick<Teacher, "id" | "name">) {
    setTeacherId(teacher.id);
    setTeacherQuery(teacher.name);
    setIsTeacherListOpen(false);
    setHighlightedTeacherIndex(0);
  }

  function togglePeriod(period: Period) {
    if (isAllDay) return;
    const next = selectedPeriods.includes(period)
      ? selectedPeriods.filter((value) => value !== period)
      : [...selectedPeriods, period];
    const sorted = [...next].sort((a, b) => a - b) as Period[];
    setSelectedPeriods(sorted);
    setManualSelectedPeriods(sorted);
  }

  function handleAllDayToggle(checked: boolean) {
    if (checked) {
      setManualSelectedPeriods(selectedPeriods);
      setSelectedPeriods(subRequiredPeriodsFirstDate);
      setIsAllDay(true);
      return;
    }

    const restored = manualSelectedPeriods.filter((period) =>
      availablePeriods.includes(period)
    ) as Period[];
    setSelectedPeriods(restored);
    setIsAllDay(false);
  }

  function setOverrideEnabled(period: Period, enabled: boolean) {
    const entry = firstDateEntryByPeriod.byPeriod.get(period);
    setPeriodOverrides((current) => ({
      ...current,
      [period]: {
        enabled,
        className: current[period]?.className ?? entry?.className ?? "",
        subjectNeeded: current[period]?.subjectNeeded ?? entry?.subject ?? "",
      },
    }));
  }

  function updateOverride(period: Period, updates: Partial<PeriodOverrideState>) {
    setPeriodOverrides((current) => ({
      ...current,
      [period]: {
        enabled: current[period]?.enabled ?? false,
        className: current[period]?.className ?? firstDateEntryByPeriod.byPeriod.get(period)?.className ?? "",
        subjectNeeded:
          current[period]?.subjectNeeded ??
          firstDateEntryByPeriod.byPeriod.get(period)?.subject ??
          "",
        ...updates,
      },
    }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    if (!teacherId) {
      setError("Please select a teacher from the filtered list.");
      return;
    }
    if (selectedSchoolDates.length === 0) {
      setError("Selected date range does not include any school days.");
      return;
    }
    if (selectedPeriods.length === 0) {
      setError("Please select at least one absent period.");
      return;
    }

    const invalidLockedRows = previewRows.filter(
      (row) => !row.override.enabled && !row.subjectNeeded.trim()
    );
    if (invalidLockedRows.length > 0) {
      setError(
        `Missing schedule subject for period(s): ${invalidLockedRows
          .map((row) => row.period)
          .join(", ")}. Enable override and choose a subject to continue.`
      );
      return;
    }

    const invalidOverrideRows = previewRows.filter((row) => {
      if (!row.override.enabled) return false;
      return !row.override.className.trim() || !row.override.subjectNeeded.trim();
    });
    if (invalidOverrideRows.length > 0) {
      setError(
        `Override rows must include class and subject for period(s): ${invalidOverrideRows
          .map((row) => row.period)
          .join(", ")}.`
      );
      return;
    }

    setSaving(true);

    try {
      const response = await fetch("/api/absences/report-v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teacherId,
          startDate,
          endDate,
          selectedPeriods,
          isAllDay,
          notes,
          overrides: Object.entries(periodOverrides)
            .filter(([, override]) => override.enabled)
            .map(([period, override]) => ({
              period: Number(period),
              enabled: true,
              className: override.className.trim(),
              subjectNeeded: override.subjectNeeded.trim(),
            })),
        }),
      });

      const body = (await response.json().catch(() => null)) as
        | ReportResponse
        | { error?: string }
        | null;

      if (!response.ok) {
        setError(body && "error" in body && body.error ? body.error : "Failed to report absence.");
        return;
      }

      const payload = body as ReportResponse;
      if (payload.created > 0 && payload.skipped.length === 0) {
        router.push("/absences");
        return;
      }

      const skippedSummary =
        payload.skipped.length > 0
          ? ` Skipped ${payload.skipped.length} row(s): ${payload.skipped
              .slice(0, 5)
              .map((row) => `${row.date} P${row.period}`)
              .join(", ")}.`
          : "";
      const warningSummary =
        payload.warnings.length > 0
          ? ` Warnings: ${payload.warnings.slice(0, 2).join(" | ")}`
          : "";
      setError(
        `Created ${payload.created} period absence record(s). Replaced ${payload.replaced} existing overlap(s).${skippedSummary}${warningSummary}`
      );
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Failed to report absence."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
      {error ? (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      ) : null}

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Absent Teacher *
        </label>
        <div className="relative">
          <input
            type="text"
            value={teacherQuery}
            onFocus={() => {
              if (teacherBlurTimeoutRef.current) {
                clearTimeout(teacherBlurTimeoutRef.current);
              }
              setIsTeacherListOpen(true);
            }}
            onBlur={() => {
              teacherBlurTimeoutRef.current = setTimeout(() => {
                setIsTeacherListOpen(false);
              }, 120);
            }}
            onChange={(event) => {
              setTeacherQuery(event.target.value);
              setTeacherId("");
              setHighlightedTeacherIndex(0);
              setIsTeacherListOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setIsTeacherListOpen(true);
                setHighlightedTeacherIndex((current) =>
                  Math.min(current + 1, Math.max(0, filteredTeachers.length - 1))
                );
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setHighlightedTeacherIndex((current) => Math.max(current - 1, 0));
              }
              if (event.key === "Enter" && isTeacherListOpen) {
                event.preventDefault();
                const selected = filteredTeachers[highlightedTeacherIndex] ?? filteredTeachers[0];
                if (selected) selectTeacher(selected);
              }
              if (event.key === "Escape") {
                setIsTeacherListOpen(false);
              }
            }}
            placeholder="Select a teacher..."
            required
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          {isTeacherListOpen && (
            <div className="absolute z-10 mt-1 w-full rounded-lg border border-gray-200 bg-white shadow-lg max-h-56 overflow-y-auto">
              {filteredTeachers.length === 0 ? (
                <div className="px-3 py-2 text-sm text-gray-500">
                  No teachers match that prefix.
                </div>
              ) : (
                filteredTeachers.map((teacher, index) => (
                  <button
                    key={teacher.id}
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      selectTeacher(teacher);
                    }}
                    className={`block w-full text-left px-3 py-2 text-sm ${
                      index === highlightedTeacherIndex
                        ? "bg-blue-50 text-blue-900"
                        : "hover:bg-gray-50 text-gray-700"
                    }`}
                  >
                    {teacher.name}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Date Range *
        </label>
        <DateRangePicker
          startDate={startDate}
          endDate={endDate}
          semester={semester}
          buttonLabel={dateRangeLabel}
          disabled={saving}
          onChange={(range) => {
            setStartDate(range.startDate);
            setEndDate(range.endDate);
          }}
        />
        {selectedSchoolDates.length > 0 ? (
          <p className="mt-2 text-xs text-gray-500">
            {selectedSchoolDates.length} school day
            {selectedSchoolDates.length === 1 ? "" : "s"} selected.
          </p>
        ) : (
          <p className="mt-2 text-xs text-amber-700">
            No school days in selected range.
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="block text-sm font-medium text-gray-700">
            Absent Periods *
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={isAllDay}
              onChange={(event) => handleAllDayToggle(event.target.checked)}
              className="rounded border-gray-300"
            />
            All day
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {availablePeriods.map((period) => {
            const periodTime = activeProfile?.periodTimes?.[period - 1];
            const periodTimeLabel = periodTime
              ? formatPeriodTimeCompact(periodTime.start, periodTime.end)
              : null;
            const periodLabel = activeProfile?.periodLabels?.[period - 1] ?? `Period ${period}`;

            return (
              <button
                key={period}
                type="button"
                onClick={() => togglePeriod(period)}
                disabled={isAllDay}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors border ${
                  selectedPeriods.includes(period)
                    ? "bg-red-100 text-red-800 border-red-300"
                    : "bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200"
                } ${isAllDay ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                <span className="block">{periodLabel}</span>
                {periodTimeLabel ? (
                  <span className="block text-[11px] font-normal text-gray-500">
                    ({periodTimeLabel})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-gray-900 mb-2">
          Period Coverage Rows (First Selected Date Preview)
        </h3>
        {firstDateEntryByPeriod.duplicatePeriods.length > 0 ? (
          <p className="mb-2 text-xs text-amber-700">
            Duplicate schedule rows found for period(s){" "}
            {firstDateEntryByPeriod.duplicatePeriods.join(", ")}. First class row is used.
          </p>
        ) : null}
        {previewRows.length === 0 ? (
          <p className="text-sm text-gray-500">
            No periods selected, or no sub-required classes found for this date.
          </p>
        ) : (
          <div className="space-y-3">
            {previewRows.map((row) => {
              const missingLockedSubject = !row.override.enabled && !row.subjectNeeded.trim();
              const rowSubjectOptions =
                row.subjectNeeded &&
                !subjectCatalog.some(
                  (subject) =>
                    subject.trim().toLowerCase() === row.subjectNeeded.trim().toLowerCase()
                )
                  ? [row.subjectNeeded, ...subjectCatalog]
                  : subjectCatalog;
              return (
                <div
                  key={`period-row-${row.period}`}
                  className={`rounded-lg border p-3 ${
                    missingLockedSubject ? "border-amber-300 bg-amber-50" : "border-gray-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <p className="text-sm font-medium text-gray-900">Period {row.period}</p>
                    <label className="inline-flex items-center gap-2 text-xs text-gray-600">
                      <input
                        type="checkbox"
                        checked={row.override.enabled}
                        onChange={(event) => setOverrideEnabled(row.period, event.target.checked)}
                        className="rounded border-gray-300"
                      />
                      Override for this absence
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">
                        Class Name
                      </label>
                      <input
                        type="text"
                        value={row.className}
                        disabled={!row.override.enabled}
                        onChange={(event) =>
                          updateOverride(row.period, { className: event.target.value })
                        }
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-50 disabled:text-gray-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">
                        Subject
                      </label>
                      <select
                        value={row.subjectNeeded}
                        disabled={!row.override.enabled}
                        onChange={(event) =>
                          updateOverride(row.period, {
                            subjectNeeded: event.target.value,
                          })
                        }
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white disabled:bg-gray-50 disabled:text-gray-600"
                      >
                        <option value="">Select subject...</option>
                        {rowSubjectOptions.map((subject) => (
                          <option key={subject} value={subject}>
                            {subject}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {missingLockedSubject ? (
                    <p className="mt-2 text-xs text-amber-700">
                      Schedule subject is missing. Enable override to choose a subject for this report.
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="Any additional details..."
        />
      </div>

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={
            saving ||
            !teacherId ||
            selectedSchoolDates.length === 0 ||
            selectedPeriods.length === 0
          }
          className="px-6 py-2.5 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "Reporting..." : "Report Absence & Find Subs"}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-6 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
