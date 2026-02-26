import test from "node:test";
import assert from "node:assert/strict";
import { buildSubstituteInviteMessage, formatPeriodList } from "./substitute-message";

test("formatPeriodList handles single and multiple periods", () => {
  assert.equal(formatPeriodList([1]), "Period 1");
  assert.equal(formatPeriodList([3, 1, 3]), "Periods 1, 3");
});

test("buildSubstituteInviteMessage includes room and notes when present", () => {
  const message = buildSubstituteInviteMessage({
    absence: {
      teacherName: "Humphrey",
      date: "2026-02-23",
      subjectNeeded: "Science",
      className: "Grade 7 Science A",
      room: "B-203",
      notes: "Lab setup already on carts.",
    },
    assignment: {
      subTeacherName: "Jordan Lee",
      periods: [1],
    },
    referenceDate: "2026-02-23",
  });

  assert.match(message, /^Hi Jordan Lee,/);
  assert.match(
    message,
    /cover Science for Humphrey today, Monday, February 23 during Period 1\?/
  );
  assert.match(message, /Class: Grade 7 Science A/);
  assert.match(message, /Room: B-203/);
  assert.match(message, /Notes: Lab setup already on carts\./);
});

test("buildSubstituteInviteMessage uses room fallback and omits blank notes", () => {
  const message = buildSubstituteInviteMessage({
    absence: {
      teacherName: "Humphrey",
      date: "2026-02-25",
      subjectNeeded: "Science",
      className: "Grade 7 Science A",
      room: "",
      notes: "   ",
    },
    assignment: {
      subTeacherName: "Jordan Lee",
      periods: [4, 2],
    },
    referenceDate: "2026-02-23",
  });

  assert.match(
    message,
    /cover Science for Humphrey this week on Wednesday, February 25 during Periods 2, 4\?/
  );
  assert.match(message, /Room: TBD/);
  assert.equal(message.includes("Notes:"), false);
});

test("buildSubstituteInviteMessage uses tomorrow phrase for next-day coverage", () => {
  const message = buildSubstituteInviteMessage({
    absence: {
      teacherName: "Humphrey",
      date: "2026-02-24",
      subjectNeeded: "Science",
      className: "Grade 7 Science A",
      room: "B-203",
      notes: "",
    },
    assignment: {
      subTeacherName: "Jordan Lee",
      periods: [2],
    },
    referenceDate: "2026-02-23",
  });

  assert.match(
    message,
    /cover Science for Humphrey tomorrow, Tuesday, February 24 during Period 2\?/
  );
});
