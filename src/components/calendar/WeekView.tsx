"use client";

import Link from "next/link";
import {
  format,
  startOfWeek,
  eachDayOfInterval,
  endOfWeek,
  isToday,
} from "date-fns";
import type { Absence, SemesterConfig } from "@/types";

interface WeekViewProps {
  currentDate: Date;
  absences: Absence[];
  semester: SemesterConfig | null;
}

export default function WeekView({ currentDate, absences, semester }: WeekViewProps) {
  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekDays = eachDayOfInterval({
    start: weekStart,
    end: endOfWeek(currentDate, { weekStartsOn: 1 }),
  }).slice(0, 5);
  const maxConfiguredPeriod = Math.max(1, semester?.periodsPerDay ?? 8);
  const maxAbsencePeriod = absences.reduce((max, absence) => {
    const absenceMax = Math.max(...absence.periods, 0);
    return Math.max(max, absenceMax);
  }, 0);
  const periodCount = Math.max(maxConfiguredPeriod, maxAbsencePeriod);
  const periodNumbers = Array.from({ length: periodCount }, (_, index) => index + 1);

  function getAbsencesForDay(date: Date) {
    const dateStr = format(date, "yyyy-MM-dd");
    return absences.filter((a) => a.date === dateStr);
  }

  function isHoliday(date: Date): boolean {
    if (!semester) return false;
    return semester.holidays.includes(format(date, "yyyy-MM-dd"));
  }

  function isOutsideSemester(date: Date): boolean {
    if (!semester) return false;
    const dateStr = format(date, "yyyy-MM-dd");
    return dateStr < semester.startDate || dateStr > semester.endDate;
  }

  function isDayDisabled(date: Date): boolean {
    return isHoliday(date) || isOutsideSemester(date);
  }

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {/* Header row */}
        <div className="grid grid-cols-[90px_repeat(5,1fr)] border-b border-gray-200">
          <div className="p-2 bg-gray-50 border-r border-gray-200" />
          {weekDays.map((day) => {
            const holiday = isHoliday(day);
            const outside = isOutsideSemester(day);
            const disabled = holiday || outside;

            return (
              <div
                key={day.toISOString()}
                className={`p-3 text-center border-r border-gray-200 last:border-r-0 ${
                  disabled
                    ? "bg-gray-200"
                    : isToday(day)
                    ? "bg-blue-50"
                    : "bg-gray-50"
                }`}
              >
                <div className="text-xs text-gray-500 uppercase">
                  {format(day, "EEE")}
                </div>
                <div
                  className={`text-lg font-semibold ${
                    disabled
                      ? "text-gray-400"
                      : isToday(day)
                      ? "text-blue-600"
                      : "text-gray-900"
                  }`}
                >
                  {format(day, "d")}
                </div>
                {holiday && (
                  <div className="text-[10px] text-gray-400 font-medium">No School</div>
                )}
                {outside && !holiday && (
                  <div className="text-[10px] text-gray-400">Outside Semester</div>
                )}
              </div>
            );
          })}
        </div>

        {/* Period rows */}
        {periodNumbers.map((period) => (
          <div
            key={period}
            className="grid grid-cols-[90px_repeat(5,1fr)] border-b border-gray-100 last:border-b-0"
          >
            {/* Period label with times */}
            <div className="p-2 bg-gray-50 border-r border-gray-200 flex flex-col items-center justify-center">
              <span className="text-xs font-medium text-gray-500">P{period}</span>
              {semester?.periodTimes?.[period - 1] && (
                <span className="text-[10px] text-gray-400 leading-tight">
                  {semester.periodTimes[period - 1].start}–{semester.periodTimes[period - 1].end}
                </span>
              )}
            </div>

            {/* Day cells */}
            {weekDays.map((day) => {
              if (isDayDisabled(day)) {
                return (
                  <div
                    key={`${day.toISOString()}-${period}`}
                    className="p-1 border-r border-gray-100 last:border-r-0 min-h-[48px] bg-gray-100"
                  />
                );
              }

              const dayAbsences = getAbsencesForDay(day);
              const periodAbsences = dayAbsences.filter((a) =>
                a.periods.includes(period)
              );

              return (
                <div
                  key={`${day.toISOString()}-${period}`}
                  className="p-1 border-r border-gray-100 last:border-r-0 min-h-[48px]"
                >
                  {periodAbsences.map((absence) => {
                    const isCovered = absence.assignments.some(
                      (a) =>
                        a.status !== "cancelled" && a.periods.includes(period)
                    );
                    return (
                      <Link
                        key={absence.id}
                        href={`/absences/${absence.id}`}
                        className={`block px-1.5 py-0.5 rounded text-xs truncate ${
                          isCovered
                            ? "bg-green-100 text-green-800"
                            : "bg-red-100 text-red-800"
                        }`}
                      >
                        {absence.teacherName}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="flex gap-4 mt-4 text-xs text-gray-500">
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 bg-red-100 rounded" />
          Needs coverage
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 bg-green-100 rounded" />
          Covered
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 bg-gray-200 rounded" />
          Holiday / No School
        </div>
      </div>
    </>
  );
}
