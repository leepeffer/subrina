import Papa from "papaparse";
import type { ParsedSchedule } from "./ai/types";
import type { ScheduleEntry, DayOfWeek, Period } from "@/types";
import {
  inferCoverageRequirementFromClassName,
  inferSubjectFromClassName,
} from "@/lib/schedule";

const DAY_COLUMNS: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

/**
 * Hard-coded regex fallback parser for single-teacher schedule CSV format.
 * Used when no AI provider is configured or AI parsing fails.
 *
 * Expected format:
 * Row 0: "2025/2026 - Joel Rast (6thA Grade Homeroom),,,,,,"
 * Row 1: "Period,Time,Monday,Tuesday,Wednesday,Thursday ,Friday"
 * Row 2+: Period rows (1-8) mixed with non-period rows (Homeroom, Recess, Lunch)
 */
export function parseScheduleCSVFallback(csvContent: string): ParsedSchedule {
  const result = Papa.parse(csvContent, {
    header: false,
    skipEmptyLines: false,
  });
  const rows = result.data as string[][];
  const warnings: string[] = [];

  if (rows.length < 3) {
    return {
      teacherName: "Unknown Teacher",
      gradeInfo: "",
      schedule: [],
      subjects: [],
      parserUsed: "fallback",
      warnings: ["CSV has fewer than 3 rows — cannot parse"],
    };
  }

  // 1. Extract teacher name from first row
  const firstRowText = (rows[0] || []).join(",");
  let teacherName = "";
  let gradeInfo = "";

  // Pattern: "2025/2026 - Joel Rast (6thA Grade Homeroom)"
  const headerMatch = firstRowText.match(
    /\d{4}\/\d{4}\s*-\s*(.+?)\s*\((.+?)\)/
  );
  if (headerMatch) {
    teacherName = headerMatch[1].trim();
    gradeInfo = headerMatch[2].trim();
  } else {
    // Fallback: try "YYYY/YYYY - Name" without parentheses
    const simpleMatch = firstRowText.match(/\d{4}\/\d{4}\s*-\s*(.+?)(?:,|$)/);
    if (simpleMatch) {
      teacherName = simpleMatch[1].trim();
    } else {
      teacherName = "Unknown Teacher";
      warnings.push("Could not extract teacher name from header row");
    }
  }

  // 2. Find the header row with day columns
  let dayHeaderIndex = -1;
  for (let i = 0; i < Math.min(5, rows.length); i++) {
    const rowText = (rows[i] || []).join(" ").toLowerCase();
    if (rowText.includes("period") && (rowText.includes("monday") || rowText.includes("tuesday"))) {
      dayHeaderIndex = i;
      break;
    }
  }

  if (dayHeaderIndex === -1) {
    // Default: assume row 1 is headers
    dayHeaderIndex = 1;
    warnings.push(
      "Could not definitively find day header row — assuming row 2"
    );
  }

  // 3. Determine column indices for day names
  // Default: columns 2-6 = Mon-Fri (after Period and Time columns)
  const headerRow = rows[dayHeaderIndex] || [];
  const dayColumnIndices: number[] = [];

  for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
    const cellLower = (headerRow[colIdx] || "").trim().toLowerCase();
    if (
      cellLower === "monday" ||
      cellLower === "tuesday" ||
      cellLower === "wednesday" ||
      cellLower.startsWith("thursday") || // handles "Thursday " with trailing space
      cellLower === "friday"
    ) {
      dayColumnIndices.push(colIdx);
    }
  }

  // Fallback to columns 2-6 if we couldn't identify day columns
  if (dayColumnIndices.length !== 5) {
    dayColumnIndices.length = 0;
    for (let i = 2; i <= 6 && i < (headerRow.length || 7); i++) {
      dayColumnIndices.push(i);
    }
    if (dayColumnIndices.length < 5) {
      warnings.push(
        `Expected 5 day columns, found ${dayColumnIndices.length}`
      );
    }
  }

  // 4. Parse period rows
  const schedule: ScheduleEntry[] = [];
  const subjectSet = new Set<string>();

  for (let i = dayHeaderIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    // Check if first cell is a period number (1-24)
    const firstCell = (row[0] || "").trim();
    const periodNum = parseInt(firstCell, 10);
    if (isNaN(periodNum) || periodNum < 1 || periodNum > 24) {
      continue; // Skip non-period rows
    }

    // Map day columns
    for (let dayIdx = 0; dayIdx < Math.min(dayColumnIndices.length, 5); dayIdx++) {
      const colIdx = dayColumnIndices[dayIdx];
      const cellValue = (row[colIdx] || "").trim();

      if (cellValue) {
        // Normalize whitespace
        const className = cellValue.replace(/\s+/g, " ").trim();

        schedule.push({
          day: DAY_COLUMNS[dayIdx],
          period: periodNum as Period,
          className,
          subject: inferSubjectFromClassName(className),
          coverageRequirement: inferCoverageRequirementFromClassName(className),
        });

        // Extract subject: words before grade-level number
        // "Bible 6A HR6A" → "Bible"
        // "US History 11 HR6" → "US History"
        // "English 6B HR6B" → "English"
        // "MS Chapel" → "MS Chapel" (no grade number)
        const subjectMatch = className.match(/^(.+?)\s+\d/);
        if (subjectMatch) {
          subjectSet.add(subjectMatch[1].trim());
        } else {
          // No grade number found — use full class name as subject
          subjectSet.add(className);
        }
      }
    }
  }

  return {
    teacherName,
    gradeInfo,
    schedule,
    subjects: Array.from(subjectSet),
    parserUsed: "fallback",
    warnings,
  };
}
