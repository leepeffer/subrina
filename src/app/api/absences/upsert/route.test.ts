import test from "node:test";
import assert from "node:assert/strict";
import {
  mergePeriodsForTeacherProfile,
  normalizePeriodsForUpsert,
} from "./route";

test("normalizePeriodsForUpsert keeps valid periods up to 24", () => {
  assert.deepEqual(
    normalizePeriodsForUpsert([1, 8, 9, 16, 24, 25, 0, "5", 2.5]),
    [1, 8, 9, 16, 24]
  );
});

test("mergePeriodsForTeacherProfile preserves pre-k periods above 8", () => {
  assert.deepEqual(
    mergePeriodsForTeacherProfile({
      existing: [7, 8, 9, 10],
      incoming: [10, 11, 12],
      scheduleProfileId: "pre_k",
    }),
    [7, 8, 9, 10, 11, 12]
  );
});

test("mergePeriodsForTeacherProfile canonicalizes legacy period 17 for pre-k", () => {
  assert.deepEqual(
    mergePeriodsForTeacherProfile({
      existing: [15, 16],
      incoming: [17],
      scheduleProfileId: "pre_k",
    }),
    [15, 16]
  );
});

test("mergePeriodsForTeacherProfile keeps period 17 outside pre-k", () => {
  assert.deepEqual(
    mergePeriodsForTeacherProfile({
      existing: [16],
      incoming: [17],
      scheduleProfileId: "secondary",
    }),
    [16, 17]
  );
});
