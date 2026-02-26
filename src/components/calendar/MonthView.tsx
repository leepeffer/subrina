"use client";

import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
  isToday,
  isSameMonth,
  isSameDay,
  parseISO,
} from "date-fns";
import type { Absence, SemesterConfig } from "@/types";

interface MonthViewProps {
  currentDate: Date;
  absences: Absence[];
  semester: SemesterConfig | null;
  onDayClick: (date: Date) => void;
}

export default function MonthView({
  currentDate,
  absences,
  semester,
  onDayClick,
}: MonthViewProps) {
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const allDays = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

  // Filter out weekends (Sat=6, Sun=0)
  const weekdaysOnly = allDays.filter(
    (d) => d.getDay() !== 0 && d.getDay() !== 6
  );

  // Parse semester end date for "Last day of School" label
  const semesterEndDate = semester ? parseISO(semester.endDate) : null;

  // Check if current month is past the semester end month
  // If so, don't render the grid at all
  if (semester) {
    const endDate = parseISO(semester.endDate);
    const endMonth = endDate.getMonth();
    const endYear = endDate.getFullYear();
    const currentMonth = currentDate.getMonth();
    const currentYear = currentDate.getFullYear();

    if (
      currentYear > endYear ||
      (currentYear === endYear && currentMonth > endMonth)
    ) {
      return (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-gray-400 text-lg">No school this month</p>
          <p className="text-gray-300 text-sm mt-1">
            The semester ended on {format(endDate, "MMMM d, yyyy")}
          </p>
        </div>
      );
    }
  }

  function getAbsenceCount(date: Date): number {
    const dateStr = format(date, "yyyy-MM-dd");
    return absences.filter((a) => a.date === dateStr).length;
  }

  function getUncoveredCount(date: Date): number {
    const dateStr = format(date, "yyyy-MM-dd");
    return absences.filter((a) => {
      if (a.date !== dateStr) return false;
      const coveredPeriods = a.assignments
        .filter((asgn) => asgn.status !== "cancelled")
        .flatMap((asgn) => asgn.periods);
      return a.periods.some((p) => !coveredPeriods.includes(p));
    }).length;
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

  function isLastDayOfSchool(date: Date): boolean {
    if (!semesterEndDate) return false;
    return isSameDay(date, semesterEndDate);
  }

  // Chunk weekdays into weeks of 5
  const weeks: Date[][] = [];
  for (let i = 0; i < weekdaysOnly.length; i += 5) {
    weeks.push(weekdaysOnly.slice(i, i + 5));
  }

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {/* Day-of-week header — weekdays only */}
        <div className="grid grid-cols-5 border-b border-gray-200">
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => (
            <div
              key={d}
              className="p-2 text-center text-xs font-medium bg-gray-50 border-r border-gray-200 last:border-r-0 text-gray-600"
            >
              {d}
            </div>
          ))}
        </div>

        {/* Week rows */}
        {weeks.map((week, wi) => (
          <div
            key={wi}
            className="grid grid-cols-5 border-b border-gray-100 last:border-b-0"
          >
            {week.map((day) => {
              const inMonth = isSameMonth(day, currentDate);
              const holiday = isHoliday(day);
              const outside = isOutsideSemester(day);
              const disabled = !inMonth;
              const absenceCount = getAbsenceCount(day);
              const uncovered = getUncoveredCount(day);
              const allCovered = absenceCount > 0 && uncovered === 0;
              const lastDay = isLastDayOfSchool(day);

              return (
                <div
                  key={day.toISOString()}
                  onClick={() => {
                    if (inMonth) onDayClick(day);
                  }}
                  className={`p-2 min-h-[90px] border-r border-gray-100 last:border-r-0 transition-colors ${
                    disabled ? "bg-gray-50" : ""
                  } ${holiday && inMonth ? "bg-gray-200" : ""} ${
                    outside && inMonth && !holiday ? "bg-gray-100" : ""
                  } ${isToday(day) ? "ring-2 ring-inset ring-blue-400" : ""} ${
                    inMonth && !holiday && !outside
                      ? "hover:bg-blue-50 cursor-pointer"
                      : ""
                  }`}
                >
                  <div
                    className={`text-sm font-medium ${
                      !inMonth
                        ? "text-gray-300"
                        : holiday || outside
                        ? "text-gray-400"
                        : isToday(day)
                        ? "text-blue-600"
                        : "text-gray-900"
                    }`}
                  >
                    {format(day, "d")}
                  </div>

                  {lastDay && inMonth && (
                    <div className="text-[10px] text-blue-600 mt-0.5 font-semibold">
                      Last Day of School
                    </div>
                  )}

                  {holiday && inMonth && !lastDay && (
                    <div className="text-[10px] text-gray-400 mt-0.5 font-medium">
                      No School
                    </div>
                  )}

                  {outside && inMonth && !holiday && !lastDay && (
                    <div className="text-[10px] text-gray-400 mt-0.5">
                      No Classes
                    </div>
                  )}

                  {absenceCount > 0 && inMonth && !holiday && !outside && (
                    <div className="mt-1 space-y-0.5">
                      {uncovered > 0 && (
                        <div className="inline-block px-1.5 py-0.5 bg-red-100 text-red-700 text-[10px] rounded font-medium">
                          {uncovered} need{uncovered > 1 ? "" : "s"} sub
                        </div>
                      )}
                      {allCovered && (
                        <div className="inline-block px-1.5 py-0.5 bg-green-100 text-green-700 text-[10px] rounded font-medium">
                          {absenceCount} covered
                        </div>
                      )}
                      {!allCovered && uncovered < absenceCount && (
                        <div className="inline-block px-1.5 py-0.5 bg-green-100 text-green-700 text-[10px] rounded font-medium ml-0.5">
                          {absenceCount - uncovered} covered
                        </div>
                      )}
                    </div>
                  )}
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
