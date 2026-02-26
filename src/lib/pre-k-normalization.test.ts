import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePeriodListForProfile,
  normalizePreKPeriodNumber,
  normalizePreKPeriodRows,
} from "@/lib/pre-k-normalization";

function availableCell() {
  return { status: "AVAILABLE" as const, class_name: null };
}

function makeRow(period: number, monday?: { status: "BUSY" | "AVAILABLE" | "HYBRID"; className?: string | null }) {
  return {
    period,
    monday: monday
      ? {
          status: monday.status,
          class_name: monday.className ?? null,
        }
      : availableCell(),
    tuesday: availableCell(),
    wednesday: availableCell(),
    thursday: availableCell(),
    friday: availableCell(),
  };
}

test("normalizePreKPeriodNumber maps 17 to 16", () => {
  assert.equal(normalizePreKPeriodNumber(17), 16);
  assert.equal(normalizePreKPeriodNumber(16), 16);
  assert.equal(normalizePreKPeriodNumber(3), 3);
});

test("normalizePeriodListForProfile canonicalizes pre_k periods", () => {
  assert.deepEqual(
    normalizePeriodListForProfile("pre_k", [17, 16, 15, 16, 2]),
    [2, 15, 16]
  );
  assert.deepEqual(
    normalizePeriodListForProfile("secondary", [17, 16, 15, 16, 2]),
    [2, 15, 16, 17]
  );
});

test("normalizePreKPeriodRows merges legacy periods 16 and 17", () => {
  const rows = normalizePreKPeriodRows([
    makeRow(16, { status: "HYBRID", className: "Pack Up" }),
    makeRow(17, { status: "BUSY", className: "Dismissal" }),
  ]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].period, 16);
  assert.equal(rows[0].monday.status, "BUSY");
  assert.equal(rows[0].monday.class_name, "Pack Up + Dismissal");
});

test("normalizePreKPeriodRows dedupes duplicate names on merge", () => {
  const rows = normalizePreKPeriodRows([
    makeRow(16, { status: "BUSY", className: "Dismissal" }),
    makeRow(17, { status: "BUSY", className: "Dismissal" }),
  ]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].monday.class_name, "Dismissal");
});
