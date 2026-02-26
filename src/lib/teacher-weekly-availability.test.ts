import test from "node:test";
import assert from "node:assert/strict";
import {
  inferScheduleProfileIdFromPeriodCount,
  parseTeacherWeeklyAvailabilityJSON,
  remapLegacyEightPeriodRows,
  resolveImportedScheduleProfileId,
} from "@/lib/teacher-weekly-availability";

function buildPeriodRow(period: number, busyOnMonday = false) {
  return {
    period,
    monday: {
      status: busyOnMonday ? "BUSY" : "AVAILABLE",
      class_name: busyOnMonday ? `Class ${period}` : null,
    },
    tuesday: { status: "AVAILABLE", class_name: null },
    wednesday: { status: "AVAILABLE", class_name: null },
    thursday: { status: "AVAILABLE", class_name: null },
    friday: { status: "AVAILABLE", class_name: null },
  };
}

function buildPeriods(periodCount: number) {
  return Array.from({ length: periodCount }, (_, index) =>
    buildPeriodRow(index + 1, index === 0)
  );
}

function buildTeacher(overrides: Record<string, unknown> = {}) {
  return {
    teacher_id: "t-1",
    teacher_name: "Teacher One",
    status: "ok",
    warnings: [],
    errors: [],
    periods: buildPeriods(8),
    ...overrides,
  };
}

test("resolveImportedScheduleProfileId prefers explicit schedule_profile_id", () => {
  const profileId = resolveImportedScheduleProfileId({
    scheduleProfileId: "pre_k",
    profileId: "elementary",
    periodCount: 8,
  });
  assert.equal(profileId, "pre_k");
});

test("parseTeacherWeeklyAvailabilityJSON falls back to profile_id", () => {
  const payload = {
    teachers: [
      buildTeacher({
        profile_id: "elementary",
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.teachers[0]?.scheduleProfileId, "elementary");
});

test("inferScheduleProfileIdFromPeriodCount infers secondary, elementary, and pre_k", () => {
  assert.equal(inferScheduleProfileIdFromPeriodCount(10), "secondary");
  assert.equal(inferScheduleProfileIdFromPeriodCount(11), "elementary");
  assert.equal(inferScheduleProfileIdFromPeriodCount(16), "pre_k");
  assert.equal(inferScheduleProfileIdFromPeriodCount(17), "pre_k");
  assert.equal(inferScheduleProfileIdFromPeriodCount(8), undefined);
});

test("parseTeacherWeeklyAvailabilityJSON leaves profile unresolved when period count is unknown", () => {
  const payload = {
    teachers: [
      buildTeacher({
        periods: buildPeriods(12),
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.teachers[0]?.scheduleProfileId, undefined);
});

test("parseTeacherWeeklyAvailabilityJSON infers secondary for 10 periods", () => {
  const payload = {
    teachers: [
      buildTeacher({
        periods: buildPeriods(10),
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.teachers[0]?.scheduleProfileId, "secondary");
});

test("parseTeacherWeeklyAvailabilityJSON infers elementary for 11 periods", () => {
  const payload = {
    teachers: [
      buildTeacher({
        periods: buildPeriods(11),
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.teachers[0]?.scheduleProfileId, "elementary");
});

test("remapLegacyEightPeriodRows remaps explicit secondary 8-period rows", () => {
  const rows = buildPeriods(8);
  const remapped = remapLegacyEightPeriodRows({
    periods: rows,
    scheduleProfileId: "secondary",
    explicitScheduleProfile: true,
  });
  assert.deepEqual(
    remapped.map((row) => row.period),
    [1, 2, 4, 5, 6, 8, 9, 10]
  );
});

test("remapLegacyEightPeriodRows remaps explicit elementary 8-period rows", () => {
  const rows = buildPeriods(8);
  const remapped = remapLegacyEightPeriodRows({
    periods: rows,
    scheduleProfileId: "elementary",
    explicitScheduleProfile: true,
  });
  assert.deepEqual(
    remapped.map((row) => row.period),
    [1, 2, 4, 5, 7, 8, 10, 11]
  );
});

test("parseTeacherWeeklyAvailabilityJSON does not infer profile for 8 periods without explicit profile", () => {
  const payload = {
    teachers: [
      buildTeacher({
        periods: buildPeriods(8),
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.teachers[0]?.scheduleProfileId, undefined);
});

test("parseTeacherWeeklyAvailabilityJSON parses optional teacher_type when valid", () => {
  const payload = {
    teachers: [
      buildTeacher({
        teacher_type: "preschool_prek_teacher",
        periods: buildPeriods(16),
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.teachers[0]?.teacherType, "preschool_prek_teacher");
  assert.equal(parsed.teachers[0]?.scheduleProfileId, "pre_k");
});

test("parseTeacherWeeklyAvailabilityJSON merges legacy pre-k periods 16 and 17", () => {
  const payload = {
    teachers: [
      buildTeacher({
        schedule_profile_id: "pre_k",
        periods: [
          buildPeriodRow(16, true),
          {
            period: 17,
            monday: { status: "BUSY", class_name: "Dismissal" },
            tuesday: { status: "AVAILABLE", class_name: null },
            wednesday: { status: "AVAILABLE", class_name: null },
            thursday: { status: "AVAILABLE", class_name: null },
            friday: { status: "AVAILABLE", class_name: null },
          },
        ],
      }),
    ],
  };

  const parsed = parseTeacherWeeklyAvailabilityJSON(JSON.stringify(payload));
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.skipped.length, 0);
  assert.deepEqual(parsed.teachers[0]?.schedule.map((entry) => entry.period), [16]);
  assert.equal(parsed.teachers[0]?.schedule[0]?.className, "Class 16 + Dismissal");
});
