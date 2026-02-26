import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalizeScheduleEntries,
  canonicalizeScheduleEntrySubject,
  isCanonicalSubject,
  summarizeCanonicalizationWarning,
} from "@/lib/subject-canonicalization";
import type { ScheduleEntry } from "@/types";

const CATALOG = [
  "Mathematics",
  "English",
  "Science",
  "History",
  "Geography",
  "Physics",
  "Chemistry",
  "Biology",
  "Art",
  "Music",
  "Physical Education",
  "Computer Science",
  "Foreign Language",
  "Social Studies",
  "Portugues",
  "General",
];

test("isCanonicalSubject is case/diacritics insensitive", () => {
  assert.equal(isCanonicalSubject("português", CATALOG), true);
  assert.equal(isCanonicalSubject("PORTUGUES", CATALOG), true);
  assert.equal(isCanonicalSubject("Bible", CATALOG), false);
});

test("port variants map to Portugues", () => {
  for (const value of ["port", "PORT", "Português", "special port"]) {
    const result = canonicalizeScheduleEntrySubject({
      className: `${value} 1st grade`,
      subject: value,
      subjectCatalog: CATALOG,
    });
    assert.equal(result.subject, "Portugues");
    assert.equal(result.canonical, true);
  }
});

test("Math support maps to Mathematics", () => {
  const result = canonicalizeScheduleEntrySubject({
    className: "Math support 1st",
    subject: "",
    subjectCatalog: CATALOG,
  });

  assert.equal(result.subject, "Mathematics");
  assert.equal(result.reason, "alias_mathematics");
});

test("PE maps to Physical Education", () => {
  const result = canonicalizeScheduleEntrySubject({
    className: "PE 3rd",
    subject: "PE",
    subjectCatalog: CATALOG,
  });

  assert.equal(result.subject, "Physical Education");
  assert.equal(result.reason, "alias_physical_education");
});

test("ELA maps to English", () => {
  const result = canonicalizeScheduleEntrySubject({
    className: "ELA",
    subject: "ELA",
    subjectCatalog: CATALOG,
  });

  assert.equal(result.subject, "English");
  assert.equal(result.reason, "alias_english");
});

test("non-instructional rows map to General", () => {
  for (const className of ["Recess", "Student Lunch", "Nap Time"]) {
    const result = canonicalizeScheduleEntrySubject({
      className,
      subject: className,
      subjectCatalog: CATALOG,
    });
    assert.equal(result.subject, "General");
    assert.equal(result.reason, "non_instructional");
  }
});

test("unknown subjects stay unresolved", () => {
  const result = canonicalizeScheduleEntrySubject({
    className: "HG 5th",
    subject: "HG",
    subjectCatalog: CATALOG,
  });

  assert.equal(result.subject, "HG");
  assert.equal(result.unresolved, true);
  assert.equal(result.canonical, false);
});

test("canonicalizeScheduleEntries returns aggregate stats", () => {
  const schedule: ScheduleEntry[] = [
    { day: "monday", period: 1, className: "PORT 1st grade", subject: "PORT" },
    { day: "monday", period: 2, className: "Math support", subject: "" },
    { day: "monday", period: 3, className: "Bible", subject: "Bible" },
    { day: "monday", period: 4, className: "Student Lunch", subject: "Lunch" },
  ];

  const result = canonicalizeScheduleEntries(schedule, CATALOG);

  assert.deepEqual(
    result.schedule.map((entry) => entry.subject),
    ["Portugues", "Mathematics", "Bible", "General"]
  );
  assert.equal(result.stats.totalRows, 4);
  assert.equal(result.stats.changedRows, 3);
  assert.equal(result.stats.unresolvedRows, 1);
  assert.equal(result.stats.unresolvedTokenCounts["Bible"], 1);
});

test("summarizeCanonicalizationWarning includes top unresolved tokens", () => {
  const schedule: ScheduleEntry[] = [
    { day: "monday", period: 1, className: "Bible", subject: "Bible" },
    { day: "monday", period: 2, className: "HG 5th", subject: "HG" },
  ];
  const result = canonicalizeScheduleEntries(schedule, CATALOG);
  const warning = summarizeCanonicalizationWarning({
    stats: result.stats,
    context: "Import row 7",
  });

  assert.match(warning ?? "", /Import row 7: 2 row\(s\) unresolved/);
  assert.match(warning ?? "", /Bible/);
  assert.match(warning ?? "", /HG/);
});
