import test from "node:test";
import assert from "node:assert/strict";
import {
  areCoverageWindowsFullyCovered,
  isNonPeriodLabel,
  normalizeSemesterConfig,
  periodsToCoverageWindows,
  resolveTeacherScheduleProfileId,
} from "@/lib/bell-schedules";
import type { SemesterConfig, Teacher } from "@/types";

const legacySemester: SemesterConfig = {
  name: "Legacy Semester",
  startDate: "2026-01-22",
  endDate: "2026-06-11",
  periodsPerDay: 8,
  periodLabels: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"],
  periodTimes: [
    { start: "08:13", end: "08:58" },
    { start: "09:02", end: "09:47" },
    { start: "09:57", end: "10:42" },
    { start: "10:46", end: "11:31" },
    { start: "11:34", end: "12:15" },
    { start: "13:02", end: "13:47" },
    { start: "13:51", end: "14:36" },
    { start: "14:40", end: "15:25" },
  ],
  daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  holidays: [],
  defaultMaxSubsPerWeek: 6,
  notificationDefaults: {
    email: false,
    whatsapp: false,
  },
};

test("normalizeSemesterConfig seeds secondary, elementary, and pre_k profiles", () => {
  const normalized = normalizeSemesterConfig(legacySemester);
  const ids = (normalized.scheduleProfiles ?? []).map((profile) => profile.id);
  assert.deepEqual(ids.slice(0, 3), ["secondary", "elementary", "pre_k"]);
  const secondaryProfile = (normalized.scheduleProfiles ?? []).find(
    (profile) => profile.id === "secondary"
  );
  assert.equal(secondaryProfile?.periodTimes.length, 10);
  assert.equal(secondaryProfile?.periodLabels[2], "Recess");
  assert.equal(secondaryProfile?.periodLabels[6], "Lunch");
  assert.equal(normalized.periodsPerDay, 10);

  const elementaryProfile = (normalized.scheduleProfiles ?? []).find(
    (profile) => profile.id === "elementary"
  );
  assert.equal(elementaryProfile?.periodTimes.length, 11);
  assert.equal(elementaryProfile?.periodLabels[2], "Recess 1");
  assert.equal(elementaryProfile?.periodLabels[8], "Recess 2");

  const preKProfile = (normalized.scheduleProfiles ?? []).find(
    (profile) => profile.id === "pre_k"
  );
  assert.equal(preKProfile?.periodTimes.length, 16);
  assert.equal(preKProfile?.periodLabels[15], "Period 16");
  assert.deepEqual(preKProfile?.periodTimes[15], {
    start: "15:00",
    end: "15:25",
  });
  assert.equal(
    normalized.defaultScheduleProfileByTeacherType?.preschool_prek_teacher,
    "pre_k"
  );
});

test("cross-profile coverage can require multiple periods", () => {
  const semester = normalizeSemesterConfig(legacySemester);
  const secondaryP3 = periodsToCoverageWindows({
    semester,
    profileId: "secondary",
    periods: [4],
  });
  const elementaryP3P4 = periodsToCoverageWindows({
    semester,
    profileId: "elementary",
    periods: [4, 5],
  });
  const elementaryP3Only = periodsToCoverageWindows({
    semester,
    profileId: "elementary",
    periods: [4],
  });

  assert.equal(
    areCoverageWindowsFullyCovered(secondaryP3, elementaryP3P4),
    true
  );
  assert.equal(
    areCoverageWindowsFullyCovered(secondaryP3, elementaryP3Only),
    false
  );
});

test("teacher profile override wins over default mapping", () => {
  const semester = normalizeSemesterConfig(legacySemester);
  const teacher: Pick<Teacher, "teacherType" | "scheduleProfileId"> = {
    teacherType: "secondary_teacher",
    scheduleProfileId: "elementary",
  };
  assert.equal(resolveTeacherScheduleProfileId(teacher, semester), "elementary");
});

test("isNonPeriodLabel detects break/non-instructional labels", () => {
  assert.equal(isNonPeriodLabel("Recess"), true);
  assert.equal(isNonPeriodLabel("Lunch"), true);
  assert.equal(isNonPeriodLabel("Morning Meeting"), true);
  assert.equal(isNonPeriodLabel("Period 1"), false);
  assert.equal(isNonPeriodLabel("P3"), false);
});
