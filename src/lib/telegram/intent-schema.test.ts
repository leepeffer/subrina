import test from "node:test";
import assert from "node:assert/strict";
import { parseTelegramIntentJson } from "./intent-schema";

test("parses report_absence intent schema", () => {
  const parsed = parseTelegramIntentJson({
    intentType: "report_absence",
    teacherQuery: "Maria",
    dateSpec: { kind: "single", date: "2026-03-02" },
    periodSpec: { kind: "explicit_periods", periods: [4] },
    confidence: 0.9,
    missingFields: [],
    warnings: [],
  });

  assert.equal(parsed.intentType, "report_absence");
  assert.equal(parsed.teacherQuery, "Maria");
});

test("parses single weekday dateSpec", () => {
  const parsed = parseTelegramIntentJson({
    intentType: "report_absence",
    teacherQuery: "Pietro",
    dateSpec: { kind: "single", weekday: "monday" },
    periodSpec: { kind: "all_day" },
    confidence: 0.9,
    missingFields: [],
    warnings: [],
  });

  assert.equal(parsed.dateSpec?.kind, "single");
  if (parsed.dateSpec?.kind === "single") {
    assert.equal(parsed.dateSpec.weekday, "monday");
  }
});

test("parses availability_query intent schema", () => {
  const parsed = parseTelegramIntentJson({
    intentType: "availability_query",
    teacherQuery: null,
    dateSpec: null,
    periodSpec: null,
    availabilityQuery: {
      dateSpec: { kind: "single", relative: "today" },
      periodSpec: { kind: "explicit_periods", periods: [6] },
      subjectNeeded: null,
      excludeTeacherQuery: null,
    },
    confidence: 0.85,
    missingFields: [],
    warnings: [],
  });

  assert.equal(parsed.intentType, "availability_query");
  assert.equal(parsed.availabilityQuery?.periodSpec?.kind, "explicit_periods");
});

test("parses general_qna intent schema", () => {
  const parsed = parseTelegramIntentJson({
    intentType: "general_qna",
    qnaQuestion: "What is the process to request a substitute?",
    confidence: 0.8,
    missingFields: [],
    warnings: [],
  });

  assert.equal(parsed.intentType, "general_qna");
  assert.equal(parsed.qnaQuestion, "What is the process to request a substitute?");
});

test("parses unknown intent schema", () => {
  const parsed = parseTelegramIntentJson({
    intentType: "unknown",
    confidence: 0.3,
    missingFields: ["question"],
    warnings: ["Could not classify"],
  });

  assert.equal(parsed.intentType, "unknown");
});

test("rejects invalid intentType values", () => {
  assert.throws(() => {
    parseTelegramIntentJson({
      intentType: "do_something_else",
    });
  });
});

test("rejects empty single dateSpec", () => {
  assert.throws(() => {
    parseTelegramIntentJson({
      intentType: "report_absence",
      teacherQuery: "Maria",
      dateSpec: { kind: "single" },
      periodSpec: { kind: "all_day" },
    });
  });
});
