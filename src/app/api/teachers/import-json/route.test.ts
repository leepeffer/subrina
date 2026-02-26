import test from "node:test";
import assert from "node:assert/strict";
import {
  mapTeacherTypeFromProfile,
  resolveCreatedTeacherType,
  resolveUpdatedTeacherType,
  validateImportedScheduleProfileId,
} from "./route";

test("create mode: explicit imported teacher type is preserved", () => {
  const teacherType = resolveCreatedTeacherType({
    importedTeacherType: "preschool_prek_teacher",
    scheduleProfileId: "elementary",
  });
  assert.equal(teacherType, "preschool_prek_teacher");
});

test("create mode: profile mapping is used when teacher type is missing", () => {
  assert.equal(mapTeacherTypeFromProfile("pre_k"), "preschool_prek_teacher");
  assert.equal(mapTeacherTypeFromProfile("elementary"), "elementary_teacher");
  assert.equal(resolveCreatedTeacherType({ scheduleProfileId: "secondary" }), "secondary_teacher");
});

test("update mode: existing teacher type is kept", () => {
  const teacherType = resolveUpdatedTeacherType({
    teacherType: "elementary_teacher",
    isTeacherAssistant: true,
  });
  assert.equal(teacherType, "elementary_teacher");
});

test("update mode: legacy fallback still applies when teacher type is missing", () => {
  const teacherType = resolveUpdatedTeacherType({
    teacherType: undefined,
    isTeacherAssistant: true,
  });
  assert.equal(teacherType, "teacher_assistant");
});

test("profile validation: unresolved and invalid profiles are rejected", () => {
  const validIds = new Set(["secondary", "elementary", "pre_k"]);
  assert.match(
    validateImportedScheduleProfileId(undefined, validIds) ?? "",
    /Could not resolve schedule profile/
  );
  assert.equal(
    validateImportedScheduleProfileId("unknown_profile", validIds),
    'Unknown schedule profile "unknown_profile"'
  );
  assert.equal(validateImportedScheduleProfileId("pre_k", validIds), null);
});
