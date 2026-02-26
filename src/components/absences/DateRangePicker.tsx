"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getDayOfWeek, isSchoolDay } from "@/lib/dates";
import type { SemesterConfig } from "@/types";

interface DateRangePickerProps {
  startDate: string;
  endDate: string;
  semester: SemesterConfig | null;
  disabled?: boolean;
  buttonLabel: string;
  onChange: (range: { startDate: string; endDate: string }) => void;
}

interface NormalizedRange {
  startDate: string;
  endDate: string;
}

function normalizeRange(startDate: string, endDate: string): NormalizedRange {
  const start = parseISO(startDate);
  const end = parseISO(endDate);

  if (isAfter(start, end)) {
    return { startDate: endDate, endDate: startDate };
  }

  return { startDate, endDate };
}

export default function DateRangePicker({
  startDate,
  endDate,
  semester,
  disabled = false,
  buttonLabel,
  onChange,
}: DateRangePickerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(() => {
    const parsed = parseISO(startDate);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragAnchor, setDragAnchor] = useState<string | null>(null);
  const [dragCurrent, setDragCurrent] = useState<string | null>(null);

  useEffect(() => {
    function onDocumentMouseDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener("mousedown", onDocumentMouseDown);
      return () => document.removeEventListener("mousedown", onDocumentMouseDown);
    }

    return undefined;
  }, [isOpen]);

  useEffect(() => {
    function onWindowMouseUp() {
      if (!isDragging || !dragAnchor || !dragCurrent) return;
      onChange(normalizeRange(dragAnchor, dragCurrent));
      setIsDragging(false);
      setDragAnchor(null);
      setDragCurrent(null);
    }

    if (isDragging) {
      window.addEventListener("mouseup", onWindowMouseUp);
      return () => window.removeEventListener("mouseup", onWindowMouseUp);
    }

    return undefined;
  }, [dragAnchor, dragCurrent, isDragging, onChange]);

  const visibleRange = useMemo(() => {
    if (isDragging && dragAnchor && dragCurrent) {
      return normalizeRange(dragAnchor, dragCurrent);
    }
    return normalizeRange(startDate, endDate);
  }, [dragAnchor, dragCurrent, endDate, isDragging, startDate]);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  function isSelectable(dateStr: string): boolean {
    return semester ? isSchoolDay(dateStr, semester) : getDayOfWeek(dateStr) !== null;
  }

  function isDateInSelectedRange(dateStr: string): boolean {
    const date = parseISO(dateStr);
    const start = parseISO(visibleRange.startDate);
    const end = parseISO(visibleRange.endDate);
    return !isBefore(date, start) && !isAfter(date, end);
  }

  function handleDayMouseDown(dateStr: string) {
    if (disabled || !isSelectable(dateStr)) return;
    setIsDragging(true);
    setDragAnchor(dateStr);
    setDragCurrent(dateStr);
  }

  function handleDayMouseEnter(dateStr: string) {
    if (!isDragging || !dragAnchor || !isSelectable(dateStr)) return;
    setDragCurrent(dateStr);
  }

  function toggleOpen() {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        const parsed = parseISO(startDate);
        if (!Number.isNaN(parsed.getTime())) {
          setCurrentMonth(parsed);
        }
      }
      return next;
    });
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-left text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
      >
        {buttonLabel}
      </button>

      {isOpen && (
        <div className="absolute z-20 mt-2 w-[360px] rounded-xl border border-gray-200 bg-white shadow-lg p-3 select-none">
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => setCurrentMonth((prev) => addMonths(prev, -1))}
              className="p-1 rounded hover:bg-gray-100"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="text-sm font-semibold text-gray-800">
              {format(currentMonth, "MMMM yyyy")}
            </div>
            <button
              type="button"
              onClick={() => setCurrentMonth((prev) => addMonths(prev, 1))}
              className="p-1 rounded hover:bg-gray-100"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 mb-1">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => (
              <div
                key={label}
                className="text-[11px] font-medium text-gray-500 text-center py-1"
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {days.map((day) => {
              const dateStr = format(day, "yyyy-MM-dd");
              const inMonth = isSameMonth(day, currentMonth);
              const selectable = isSelectable(dateStr);
              const inRange = isDateInSelectedRange(dateStr);
              const isStart = isSameDay(day, parseISO(visibleRange.startDate));
              const isEnd = isSameDay(day, parseISO(visibleRange.endDate));
              const disabledCell = !selectable || disabled;

              return (
                <button
                  key={dateStr}
                  type="button"
                  disabled={disabledCell}
                  onMouseDown={() => handleDayMouseDown(dateStr)}
                  onMouseEnter={() => handleDayMouseEnter(dateStr)}
                  className={`h-9 rounded text-sm transition-colors ${
                    !inMonth ? "text-gray-300" : "text-gray-700"
                  } ${disabledCell ? "cursor-not-allowed bg-gray-50 text-gray-300" : ""} ${
                    inRange ? "bg-blue-100 text-blue-900" : "hover:bg-gray-100"
                  } ${
                    isStart || isEnd
                      ? "ring-1 ring-blue-500 bg-blue-600 text-white hover:bg-blue-600"
                      : ""
                  }`}
                >
                  {format(day, "d")}
                </button>
              );
            })}
          </div>

          <p className="mt-2 text-[11px] text-gray-500">
            Click and drag to select a date range.
          </p>
        </div>
      )}
    </div>
  );
}
