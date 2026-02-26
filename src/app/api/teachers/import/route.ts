import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { getTeachers, saveTeachers } from "@/lib/data";
import { parseCSVContent } from "@/lib/csv-parser";
import { inferCoverageRequirementFromClassName } from "@/lib/schedule";
import { inferTeacherTypeFromLegacyTeacher } from "@/lib/teacher-types";
import type { Teacher, ScheduleEntry, DayOfWeek, Period } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { getSubjectCatalog } from "@/lib/subject-catalog";
import {
  canonicalizeScheduleEntries,
  summarizeCanonicalizationWarning,
} from "@/lib/subject-canonicalization";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

const VALID_DAYS: DayOfWeek[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const VALID_PERIODS: Period[] = Array.from({ length: 24 }, (_, i) => i + 1);

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const { csvContent, mapping, mode } = body;

  if (!csvContent || !mapping) {
    return NextResponse.json({ error: "Missing csvContent or mapping" }, { status: 400 });
  }

  const parsed = parseCSVContent(csvContent);
  if (parsed.rows.length === 0) {
    return NextResponse.json({ error: "No data rows found in CSV" }, { status: 400 });
  }

  const existingTeachers = await getTeachers();
  const subjectCatalog = await getSubjectCatalog();
  const existingByEmail = new Map(existingTeachers.map((t) => [t.email.toLowerCase(), t]));

  const created: Teacher[] = [];
  const updated: Teacher[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const errors: { row: number; error: string }[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < parsed.rows.length; i++) {
    const row = parsed.rows[i];
    try {
      const name = mapping.name ? row[mapping.name]?.trim() : "";
      const email = mapping.email ? row[mapping.email]?.trim().toLowerCase() : "";
      const phone = mapping.phone ? row[mapping.phone]?.trim() : "";
      const subjectsRaw = mapping.subjects ? row[mapping.subjects]?.trim() : "";
      const subjects = subjectsRaw
        ? subjectsRaw.split(",").map((s: string) => s.trim()).filter(Boolean)
        : [];
      const isTA = mapping.isTA
        ? ["yes", "true", "1"].includes(row[mapping.isTA]?.trim().toLowerCase())
        : false;
      const hasTeacherTypeMapping = Boolean(mapping.isTA);
      const hasSubjectsMapping = Boolean(mapping.subjects);

      if (!name) {
        skipped.push({ row: i + 1, reason: "Missing name" });
        continue;
      }

      // Build schedule from mapped schedule columns
      const schedule: ScheduleEntry[] = [];
      if (mapping.scheduleColumns) {
        for (const [colName, config] of Object.entries(mapping.scheduleColumns)) {
          const value = row[colName]?.trim();
          if (value) {
            const dayLower = (config as { day: string; period: number }).day.toLowerCase() as DayOfWeek;
            const period = (config as { day: string; period: number }).period as Period;
            if (VALID_DAYS.includes(dayLower) && VALID_PERIODS.includes(period)) {
              schedule.push({
                day: dayLower,
                period,
                className: value,
                coverageRequirement: inferCoverageRequirementFromClassName(value),
              });
            }
          }
        }
      }
      const canonicalizedSchedule = canonicalizeScheduleEntries(
        schedule,
        subjectCatalog.subjects
      );
      const canonicalWarning = summarizeCanonicalizationWarning({
        stats: canonicalizedSchedule.stats,
        context: `CSV row ${i + 1}`,
      });
      if (canonicalWarning) warnings.push(canonicalWarning);

      const now = new Date().toISOString();
      const existing = existingByEmail.get(email);

      if (existing && mode !== "create") {
        // Update existing teacher
        const updatedTeacher: Teacher = {
          ...existing,
          name: name || existing.name,
          phone: phone || existing.phone,
          teacherType: hasTeacherTypeMapping
            ? isTA
              ? "teacher_assistant"
              : "secondary_teacher"
            : existing.teacherType ?? inferTeacherTypeFromLegacyTeacher(existing),
          subjects: hasSubjectsMapping ? subjects : existing.subjects,
          schedule:
            canonicalizedSchedule.schedule.length > 0
              ? canonicalizedSchedule.schedule
              : existing.schedule,
          updatedAt: now,
        };
        updated.push(updatedTeacher);
      } else if (!existing && mode !== "update") {
        // Create new teacher
        const newTeacher: Teacher = {
          id: uuid(),
          name,
          nickname: "",
          email,
          phone,
          teacherType: isTA ? "teacher_assistant" : "secondary_teacher",
          subjects,
          schedule: canonicalizedSchedule.schedule,
          availabilityPreferences: { preferNot: [], preferYes: [] },
          maxSubsPerWeek: 5,
          notes: "",
          createdAt: now,
          updatedAt: now,
        };
        created.push(newTeacher);
      } else {
        skipped.push({
          row: i + 1,
          reason: existing
            ? "Teacher exists (create mode)"
            : "Teacher not found (update mode)",
        });
      }
    } catch (err) {
      errors.push({
        row: i + 1,
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  // Apply changes
  const finalTeachers = [...existingTeachers];
  for (const u of updated) {
    const idx = finalTeachers.findIndex((t) => t.id === u.id);
    if (idx !== -1) finalTeachers[idx] = u;
  }
  for (const c of created) {
    finalTeachers.push(c);
  }
  await saveTeachers(finalTeachers);

  return NextResponse.json({
    created: created.length,
    updated: updated.length,
    skipped,
    errors,
    warnings,
    total: parsed.rows.length,
  });
}
