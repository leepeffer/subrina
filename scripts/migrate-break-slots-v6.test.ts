import test from "node:test";
import assert from "node:assert/strict";
import {
  mapLegacyPeriodForProfile,
  remapLegacyPeriodListForProfile,
  remapTeacherScheduleRows,
  shouldRemapPeriodSetForProfile,
} from "./migrate-break-slots-v6";

test("secondary legacy period mapping table is correct", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map((period) =>
      mapLegacyPeriodForProfile("secondary", period)
    ),
    [1, 2, 4, 5, 6, 8, 9, 10]
  );
});

test("elementary legacy period mapping table is correct", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8].map((period) =>
      mapLegacyPeriodForProfile("elementary", period)
    ),
    [1, 2, 4, 5, 7, 8, 10, 11]
  );
});

test("remapLegacyPeriodListForProfile deduplicates and sorts", () => {
  const remapped = remapLegacyPeriodListForProfile("secondary", [8, 3, 8, 1]);
  assert.deepEqual(remapped, [1, 4, 10]);
});

test("shouldRemapPeriodSetForProfile only remaps legacy-range periods", () => {
  assert.equal(shouldRemapPeriodSetForProfile("secondary", [1, 2, 8]), false);
  assert.equal(shouldRemapPeriodSetForProfile("secondary", [1, 3, 8]), true);
  assert.equal(shouldRemapPeriodSetForProfile("secondary", [1, 9]), false);
  assert.equal(shouldRemapPeriodSetForProfile("elementary", [1, 8]), false);
  assert.equal(shouldRemapPeriodSetForProfile("elementary", [3, 8]), true);
  assert.equal(shouldRemapPeriodSetForProfile("elementary", [3, 10]), false);
  assert.equal(shouldRemapPeriodSetForProfile("secondary", []), false);
});

test("remapTeacherScheduleRows remaps and deduplicates by day+period", () => {
  const remapped = remapTeacherScheduleRows(
    [
      { day: "monday", period: 3, className: "Old P3" },
      { day: "monday", period: 4, className: "Old P4" },
      { day: "monday", period: 3, className: "Duplicate Old P3" },
    ],
    "secondary"
  );

  assert.deepEqual(
    remapped.map((row) => ({ day: row.day, period: row.period, className: row.className })),
    [
      { day: "monday", period: 4, className: "Old P3" },
      { day: "monday", period: 5, className: "Old P4" },
    ]
  );
});
