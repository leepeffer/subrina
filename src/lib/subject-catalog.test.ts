import test from "node:test";
import assert from "node:assert/strict";
import { ensureRequiredSubjects, normalizeSubjectList } from "./subject-catalog";

test("normalizeSubjectList trims, deduplicates, and ignores empty values", () => {
  const result = normalizeSubjectList([
    " English ",
    "english",
    "",
    "Science",
    null,
    " Science ",
    "Portugues",
  ]);

  assert.deepEqual(result, ["English", "Science", "Portugues"]);
});

test("ensureRequiredSubjects adds Portugues and General when missing", () => {
  const result = ensureRequiredSubjects(["English"]);
  assert.deepEqual(result, ["English", "Portugues", "General"]);
});
