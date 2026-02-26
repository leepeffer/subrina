import test from "node:test";
import assert from "node:assert/strict";
import {
  inferTeacherTypeFromLegacyTeacher,
  isTeacherAssistantType,
} from "@/lib/teacher-types";

test("inferTeacherTypeFromLegacyTeacher maps legacy TA flag", () => {
  assert.equal(
    inferTeacherTypeFromLegacyTeacher({ isTeacherAssistant: true }),
    "teacher_assistant"
  );
  assert.equal(
    inferTeacherTypeFromLegacyTeacher({ isTeacherAssistant: false }),
    "secondary_teacher"
  );
});

test("isTeacherAssistantType checks enum type", () => {
  assert.equal(isTeacherAssistantType({ teacherType: "teacher_assistant" }), true);
  assert.equal(isTeacherAssistantType({ teacherType: "secondary_teacher" }), false);
});
