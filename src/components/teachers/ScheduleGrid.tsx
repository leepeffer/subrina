"use client";

import { useState } from "react";
import { DAYS_OF_WEEK, DAY_LABELS, PERIODS } from "@/lib/constants";
import { isNonPeriodLabel } from "@/lib/bell-schedules";
import type {
  DayOfWeek,
  Period,
  PeriodTime,
  ScheduleCoverage,
  ScheduleEntry,
} from "@/types";

interface ScheduleGridProps {
  schedule: ScheduleEntry[];
  onChange: (schedule: ScheduleEntry[]) => void;
  readOnly?: boolean;
  periodNumbers?: Period[];
  periodLabels?: string[];
  periodTimes?: PeriodTime[];
  subjectOptions?: string[];
}

export default function ScheduleGrid({
  schedule,
  onChange,
  readOnly = false,
  periodNumbers = PERIODS,
  periodLabels,
  periodTimes,
  subjectOptions = [],
}: ScheduleGridProps) {
  const [editingCell, setEditingCell] = useState<{
    day: DayOfWeek;
    period: Period;
  } | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editSubjectValue, setEditSubjectValue] = useState("");
  const [editCoverageRequirement, setEditCoverageRequirement] =
    useState<ScheduleCoverage>("requires_sub");
  const [editError, setEditError] = useState("");

  function getEntry(day: DayOfWeek, period: Period) {
    return schedule.find((e) => e.day === day && e.period === period);
  }

  function startEditingCell(day: DayOfWeek, period: Period) {
    if (readOnly) return;
    const existing = getEntry(day, period);
    setEditingCell({ day, period });
    setEditValue(existing?.className ?? "");
    setEditSubjectValue(existing?.subject ?? "");
    setEditCoverageRequirement(existing?.coverageRequirement ?? "requires_sub");
    setEditError("");
  }

  function handleLeftClick(day: DayOfWeek, period: Period) {
    if (readOnly) return;
    startEditingCell(day, period);
  }

  function handleRightClick(
    e: React.MouseEvent<HTMLTableCellElement>,
    day: DayOfWeek,
    period: Period
  ) {
    if (readOnly) return;
    e.preventDefault();
    const existing = getEntry(day, period);
    if (existing) {
      toggleCoverage(day, period);
      return;
    }
    startEditingCell(day, period);
  }

  function toggleCoverage(day: DayOfWeek, period: Period) {
    const existing = getEntry(day, period);
    if (!existing) return;

    const nextCoverage: ScheduleCoverage =
      existing.coverageRequirement === "no_sub_required"
        ? "requires_sub"
        : "no_sub_required";

    onChange(
      schedule.map((entry) =>
        entry.day === day && entry.period === period
          ? { ...entry, coverageRequirement: nextCoverage }
          : entry
      )
    );
  }

  function saveCell() {
    if (!editingCell) return;
    const className = editValue.trim();
    const subject = editSubjectValue.trim();

    if (className && !subject) {
      setEditError("Subject is required.");
      return;
    }

    const existing = getEntry(editingCell.day, editingCell.period);
    const filtered = schedule.filter(
      (e) => !(e.day === editingCell.day && e.period === editingCell.period)
    );

    if (className) {
      filtered.push({
        day: editingCell.day,
        period: editingCell.period,
        className,
        subject,
        ...(existing?.room ? { room: existing.room } : {}),
        coverageRequirement: editCoverageRequirement,
      });
    }

    onChange(filtered);
    setEditingCell(null);
    setEditError("");
  }

  function cancelEditing() {
    setEditingCell(null);
    setEditError("");
  }

  const effectiveSubjectOptions =
    editSubjectValue &&
    !subjectOptions.some(
      (subject) => subject.trim().toLowerCase() === editSubjectValue.trim().toLowerCase()
    )
      ? [editSubjectValue, ...subjectOptions]
      : subjectOptions;

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className="p-2 border border-gray-200 bg-gray-100 text-left w-20">
              Period
            </th>
            {DAYS_OF_WEEK.map((day) => (
              <th
                key={day}
                className="p-2 border border-gray-200 bg-gray-100 text-center"
              >
                {DAY_LABELS[day]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periodNumbers.map((period) => {
            const isNonPeriodRow = isNonPeriodLabel(periodLabels?.[period - 1]);
            return (
              <tr key={period}>
                <td
                  className={`p-2 border border-gray-200 font-medium ${
                    isNonPeriodRow ? "bg-emerald-100" : "bg-gray-50"
                  }`}
                >
                  <span className="block">
                    {periodLabels?.[period - 1] ?? `P${period}`}
                  </span>
                  {periodTimes?.[period - 1] && (
                    <span className="block text-[10px] font-normal text-gray-500 leading-tight">
                      {periodTimes[period - 1].start}-{periodTimes[period - 1].end}
                    </span>
                  )}
                </td>
                {DAYS_OF_WEEK.map((day) => {
                  const entry = getEntry(day, period);
                  const isEditing =
                    editingCell?.day === day && editingCell?.period === period;

                  return (
                    <td
                      key={`${day}-${period}`}
                      className={`p-1 border border-gray-200 text-center cursor-pointer transition-colors ${
                        entry
                          ? entry.coverageRequirement === "no_sub_required"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-blue-100 text-blue-800"
                          : isNonPeriodRow
                            ? "bg-emerald-50 hover:bg-emerald-100 text-gray-700"
                            : "bg-white hover:bg-gray-50"
                      } ${readOnly ? "cursor-default" : ""}`}
                      onClick={() => !isEditing && handleLeftClick(day, period)}
                      onContextMenu={(e) =>
                        !isEditing && handleRightClick(e, day, period)
                      }
                    >
                      {isEditing ? (
                        <div
                          className="space-y-1"
                          onClick={(event) => event.stopPropagation()}
                          onContextMenu={(event) => event.preventDefault()}
                        >
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveCell();
                              if (e.key === "Escape") cancelEditing();
                            }}
                            className="w-full px-1 py-0.5 text-xs border border-blue-400 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                            placeholder="Class name..."
                            autoFocus
                          />
                          <select
                            value={editSubjectValue}
                            onChange={(event) => {
                              setEditSubjectValue(event.target.value);
                              if (event.target.value.trim()) setEditError("");
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") cancelEditing();
                            }}
                            className="w-full px-1 py-0.5 text-xs border border-blue-400 rounded bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            <option value="">Select subject...</option>
                            {effectiveSubjectOptions.map((subject) => (
                              <option key={subject} value={subject}>
                                {subject}
                              </option>
                            ))}
                          </select>
                          {editError ? (
                            <p className="text-[10px] text-red-600">{editError}</p>
                          ) : null}
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={saveCell}
                              className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-medium"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditing}
                              className="px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 text-[10px] font-medium"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : entry ? (
                        <div className="leading-tight">
                          <span className="text-xs font-medium block">
                            {entry.className}
                          </span>
                          {entry.subject ? (
                            <span className="text-[10px] text-gray-700 block">
                              {entry.subject}
                            </span>
                          ) : null}
                          {entry.coverageRequirement === "no_sub_required" && (
                            <span className="text-[10px] uppercase tracking-wide font-semibold">
                              No Sub
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-300">-</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!readOnly && (
        <div className="mt-2 space-y-1 text-xs text-gray-500">
          <p>Left-click any cell to add or edit class text.</p>
          <p>
            Right-click a filled cell to toggle between normal class coverage and
            &quot;No sub required&quot;.
          </p>
        </div>
      )}
    </div>
  );
}
