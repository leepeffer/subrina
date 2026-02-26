import { NextRequest, NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { getTeachers, saveTeachers } from "@/lib/data";
import { parseScheduleCSV } from "@/lib/ai";
import type { Teacher } from "@/types";
import { verifyApiRequest } from "@/lib/api-auth";
import { getSubjectCatalog } from "@/lib/subject-catalog";
import {
  canonicalizeScheduleEntries,
  summarizeCanonicalizationWarning,
} from "@/lib/subject-canonicalization";
import { isDemoReadOnlyMode } from "@/lib/demo-mode";
import { readOnlyDemoResponse } from "@/lib/demo-responses";

export async function POST(request: NextRequest) {
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized) return auth.response;

  const body = await request.json();
  const { csvContent } = body;

  if (!csvContent || typeof csvContent !== "string") {
    return NextResponse.json(
      { error: "Missing or invalid csvContent" },
      { status: 400 }
    );
  }

  try {
    // Parse the schedule (AI-first, fallback to regex)
    const parsed = await parseScheduleCSV(csvContent, {
      userId: auth.user?.uid,
    });

    if (!parsed.teacherName || parsed.teacherName === "Unknown Teacher") {
      return NextResponse.json(
        {
          error: "Could not extract teacher name from CSV",
          parsed,
        },
        { status: 400 }
      );
    }

    const existingTeachers = await getTeachers();
    const subjectCatalog = await getSubjectCatalog();
    const now = new Date().toISOString();
    const canonicalizedSchedule = canonicalizeScheduleEntries(
      parsed.schedule,
      subjectCatalog.subjects
    );
    const canonicalWarning = summarizeCanonicalizationWarning({
      stats: canonicalizedSchedule.stats,
      context: "Schedule import",
    });
    const warnings = [...(parsed.warnings ?? [])];
    if (canonicalWarning) warnings.push(canonicalWarning);

    // Find existing teacher by name (case-insensitive)
    const existing = existingTeachers.find(
      (t) => t.name.toLowerCase() === parsed.teacherName.toLowerCase()
    );

    if (existing) {
      // Update existing teacher's schedule and subjects
      const updatedTeacher: Teacher = {
        ...existing,
        schedule: canonicalizedSchedule.schedule,
        subjects: existing.subjects,
        notes: parsed.gradeInfo
          ? existing.notes
            ? `${existing.notes} | Grade/Role: ${parsed.gradeInfo}`
            : `Grade/Role: ${parsed.gradeInfo}`
          : existing.notes,
        updatedAt: now,
      };

      const finalTeachers = existingTeachers.map((t) =>
        t.id === existing.id ? updatedTeacher : t
      );
      await saveTeachers(finalTeachers);

      return NextResponse.json({
        action: "updated",
        teacher: updatedTeacher,
        parserUsed: parsed.parserUsed,
        confidence: parsed.confidence,
        warnings,
      });
    } else {
      // Create new teacher
      const newTeacher: Teacher = {
        id: uuid(),
        name: parsed.teacherName,
        nickname: "",
        email: "",
        phone: "",
        teacherType: "secondary_teacher",
        subjects: [],
        schedule: canonicalizedSchedule.schedule,
        availabilityPreferences: { preferNot: [], preferYes: [] },
        maxSubsPerWeek: 5,
        notes: parsed.gradeInfo ? `Grade/Role: ${parsed.gradeInfo}` : "",
        createdAt: now,
        updatedAt: now,
      };

      existingTeachers.push(newTeacher);
      await saveTeachers(existingTeachers);

      return NextResponse.json({
        action: "created",
        teacher: newTeacher,
        parserUsed: parsed.parserUsed,
        confidence: parsed.confidence,
        warnings,
      });
    }
  } catch (error) {
    return NextResponse.json(
      {
        error: "Failed to parse schedule CSV",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
