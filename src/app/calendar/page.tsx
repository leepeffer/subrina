"use client";

import { useState, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import AppShell from "@/components/layout/AppShell";
import WeekView from "@/components/calendar/WeekView";
import MonthView from "@/components/calendar/MonthView";
import {
  format,
  startOfWeek,
  addWeeks,
  subWeeks,
  addMonths,
  subMonths,
  eachDayOfInterval,
  endOfWeek,
  parseISO,
} from "date-fns";
import type { Absence, SemesterConfig } from "@/types";

type CalendarView = "week" | "month";

export default function CalendarPage() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState<CalendarView>("month");
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [semester, setSemester] = useState<SemesterConfig | null>(null);

  useEffect(() => {
    fetch("/api/absences")
      .then((res) => res.json())
      .then(setAbsences);
    fetch("/api/semester")
      .then((res) => res.json())
      .then(setSemester);
  }, []);

  // Semester boundary date for navigation clamping
  const semesterEnd = semester ? parseISO(semester.endDate) : null;

  // Check if navigating forward would go past the semester end month
  function canNavigateForward(): boolean {
    if (!semesterEnd) return true;
    if (view === "month") {
      const nextMonth = addMonths(currentDate, 1);
      // Allow navigating up to the semester end month, not beyond
      return (
        nextMonth.getFullYear() < semesterEnd.getFullYear() ||
        (nextMonth.getFullYear() === semesterEnd.getFullYear() &&
          nextMonth.getMonth() <= semesterEnd.getMonth())
      );
    } else {
      const nextWeek = addWeeks(currentDate, 1);
      const nextWeekStart = startOfWeek(nextWeek, { weekStartsOn: 1 });
      // Allow if the week start is still in or before the semester end month
      return (
        nextWeekStart.getFullYear() < semesterEnd.getFullYear() ||
        (nextWeekStart.getFullYear() === semesterEnd.getFullYear() &&
          nextWeekStart.getMonth() <= semesterEnd.getMonth())
      );
    }
  }

  function navigateBack() {
    setCurrentDate(
      view === "week" ? subWeeks(currentDate, 1) : subMonths(currentDate, 1)
    );
  }

  function navigateForward() {
    if (!canNavigateForward()) return;
    setCurrentDate(
      view === "week" ? addWeeks(currentDate, 1) : addMonths(currentDate, 1)
    );
  }

  function handleDayClick(date: Date) {
    setCurrentDate(date);
    setView("week");
  }

  const forwardDisabled = !canNavigateForward();

  // Compute header label
  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekDays = eachDayOfInterval({
    start: weekStart,
    end: endOfWeek(currentDate, { weekStartsOn: 1 }),
  }).slice(0, 5);

  const headerLabel =
    view === "week"
      ? `${format(weekStart, "MMM d")} – ${format(weekDays[4], "MMM d, yyyy")}`
      : format(currentDate, "MMMM yyyy");

  return (
    <AppShell>
      <div>
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Calendar</h1>
            {semester && (
              <p className="text-sm text-gray-400 mt-0.5">{semester.name}</p>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* View toggle */}
            <div className="flex items-center bg-gray-100 rounded-lg p-1">
              <button
                onClick={() => setView("month")}
                className={`px-3 py-1.5 text-sm rounded-md font-medium transition-colors ${
                  view === "month"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Month
              </button>
              <button
                onClick={() => setView("week")}
                className={`px-3 py-1.5 text-sm rounded-md font-medium transition-colors ${
                  view === "week"
                    ? "bg-white text-gray-900 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Week
              </button>
            </div>

            {/* Navigation */}
            <button
              onClick={navigateBack}
              className="p-2 hover:bg-gray-100 rounded-lg"
            >
              <ChevronLeft size={20} />
            </button>
            <span className="font-medium text-gray-700 min-w-[220px] text-center">
              {headerLabel}
            </span>
            <button
              onClick={navigateForward}
              disabled={forwardDisabled}
              className={`p-2 rounded-lg ${
                forwardDisabled
                  ? "text-gray-300 cursor-not-allowed"
                  : "hover:bg-gray-100"
              }`}
            >
              <ChevronRight size={20} />
            </button>
            <button
              onClick={() => setCurrentDate(new Date())}
              className="px-3 py-1.5 text-sm bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100"
            >
              Today
            </button>
          </div>
        </div>

        {view === "week" ? (
          <WeekView
            currentDate={currentDate}
            absences={absences}
            semester={semester}
          />
        ) : (
          <MonthView
            currentDate={currentDate}
            absences={absences}
            semester={semester}
            onDayClick={handleDayClick}
          />
        )}
      </div>
    </AppShell>
  );
}
