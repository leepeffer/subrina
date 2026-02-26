import test from "node:test";
import assert from "node:assert/strict";
import {
  mapLegacyPeriodForProfile,
  remapLegacyPeriodListForProfile,
  shouldRemapLegacyProfilePeriods,
} from "./migrate-break-slots-v5";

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

test("shouldRemapLegacyProfilePeriods guards idempotency by period count", () => {
  assert.equal(shouldRemapLegacyProfilePeriods("secondary", 8), true);
  assert.equal(shouldRemapLegacyProfilePeriods("secondary", 10), false);
  assert.equal(shouldRemapLegacyProfilePeriods("elementary", 8), true);
  assert.equal(shouldRemapLegacyProfilePeriods("elementary", 11), false);
});
