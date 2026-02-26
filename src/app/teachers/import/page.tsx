"use client";

import { useState } from "react";
import Link from "next/link";
import AppShell from "@/components/layout/AppShell";
import { ArrowLeft, Upload } from "lucide-react";
import Papa from "papaparse";
import { DAYS_OF_WEEK, DAY_LABELS } from "@/lib/constants";
import { useAppMode } from "@/components/layout/AppModeProvider";

const IMPORT_PERIODS = Array.from({ length: 24 }, (_, index) => index + 1);

type Step = "upload" | "map" | "preview" | "result";
type ImportFormat = "csv" | "json";
type ImportMode = "upsert" | "create" | "update";

interface ColumnMapping {
  name: string | null;
  email: string | null;
  phone: string | null;
  subjects: string | null;
  isTA: string | null;
  scheduleColumns: Record<string, { day: string; period: number }>;
}

interface ImportResult {
  created: number;
  updated: number;
  skipped: { row: number; reason: string }[];
  errors: { row: number; error: string }[];
  total: number;
}

interface JsonPreview {
  totalTeachers: number;
  teacherNames: string[];
  flaggedTeachers: number;
}

const DEFAULT_MAPPING: ColumnMapping = {
  name: null,
  email: null,
  phone: null,
  subjects: null,
  isTA: null,
  scheduleColumns: {},
};

type ExampleDay = "monday" | "tuesday" | "wednesday" | "thursday" | "friday";
type ExampleDayCell = {
  status: "BUSY" | "AVAILABLE";
  class_name: string | null;
};

const EXAMPLE_DAYS: ExampleDay[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

function allDaysBusy(className: string): Record<ExampleDay, string> {
  return {
    monday: className,
    tuesday: className,
    wednesday: className,
    thursday: className,
    friday: className,
  };
}

function buildExamplePeriod(
  period: number,
  busyByDay: Partial<Record<ExampleDay, string>>
) {
  const row: Record<ExampleDay, ExampleDayCell> = {
    monday: { status: "AVAILABLE", class_name: null },
    tuesday: { status: "AVAILABLE", class_name: null },
    wednesday: { status: "AVAILABLE", class_name: null },
    thursday: { status: "AVAILABLE", class_name: null },
    friday: { status: "AVAILABLE", class_name: null },
  };

  for (const day of EXAMPLE_DAYS) {
    const className = busyByDay[day];
    if (className) {
      row[day] = { status: "BUSY", class_name: className };
    }
  }

  return { period, ...row };
}

const IDEAL_JSON_IMPORT_EXAMPLE = {
  teachers: [
    {
      teacher_id: "elementary-002",
      teacher_name: "Sample Elementary Teacher",
      schedule_profile_id: "elementary",
      teacher_type: "elementary_teacher",
      school_year: "2025-2026",
      grade_info: "Grade 2",
      subjects: ["Math", "ELA", "Science"],
      source_file: "teacher-weekly-availability-elementary.json",
      status: "ok",
      warnings: [],
      errors: [],
      periods: [
        buildExamplePeriod(1, allDaysBusy("Homeroom - Morning Meeting")),
        buildExamplePeriod(2, allDaysBusy("Math Block")),
        buildExamplePeriod(3, allDaysBusy("ELA Reading")),
        buildExamplePeriod(4, allDaysBusy("ELA Writing")),
        buildExamplePeriod(5, {
          monday: "Science",
          wednesday: "Social Studies",
          friday: "Science Lab",
        }),
        buildExamplePeriod(6, allDaysBusy("Intervention / Small Groups")),
        buildExamplePeriod(7, allDaysBusy("Homeroom - Closing Lesson")),
        buildExamplePeriod(8, {
          monday: "Parent Dismissal Duty",
          tuesday: "Parent Dismissal Duty",
          wednesday: "Parent Dismissal Duty",
          thursday: "Parent Dismissal Duty",
          friday: "Parent Dismissal Duty",
        }),
      ],
    },
    {
      teacher_id: "prek-101",
      teacher_name: "Sample Pre-K Teacher",
      schedule_profile_id: "pre_k",
      teacher_type: "preschool_prek_teacher",
      school_year: "2025-2026",
      grade_info: "Pre-K Room A",
      subjects: ["Early Literacy", "Early Math"],
      source_file: "teacher-weekly-availability-prek.json",
      status: "ok",
      warnings: [],
      errors: [],
      periods: [
        buildExamplePeriod(1, allDaysBusy("Arrival / Greetings")),
        buildExamplePeriod(2, allDaysBusy("Morning Circle")),
        buildExamplePeriod(3, allDaysBusy("Literacy Centers")),
        buildExamplePeriod(4, allDaysBusy("Snack")),
        buildExamplePeriod(5, allDaysBusy("Math Exploration")),
        buildExamplePeriod(6, allDaysBusy("Outdoor Recess")),
        buildExamplePeriod(7, allDaysBusy("Potty / Hygiene")),
        buildExamplePeriod(8, allDaysBusy("Transition")),
        buildExamplePeriod(9, allDaysBusy("Read Aloud")),
        buildExamplePeriod(10, allDaysBusy("Lunch")),
        buildExamplePeriod(11, {}),
        buildExamplePeriod(12, {}),
        buildExamplePeriod(13, {}),
        buildExamplePeriod(14, allDaysBusy("Science / Art Rotation")),
        buildExamplePeriod(15, allDaysBusy("Closing Circle")),
        buildExamplePeriod(16, allDaysBusy("Dismissal Prep + Dismissal")),
      ],
    },
  ],
};

const IDEAL_JSON_IMPORT_EXAMPLE_TEXT = JSON.stringify(
  IDEAL_JSON_IMPORT_EXAMPLE,
  null,
  2
);

export default function ImportPage() {
  const appMode = useAppMode();
  const [format, setFormat] = useState<ImportFormat>("csv");
  const [step, setStep] = useState<Step>("upload");
  const [csvContent, setCsvContent] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>(DEFAULT_MAPPING);
  const [jsonContent, setJsonContent] = useState("");
  const [jsonPreview, setJsonPreview] = useState<JsonPreview | null>(null);
  const [mode, setMode] = useState<ImportMode>("upsert");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [showJsonExample, setShowJsonExample] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  if (appMode.demoReadOnly) {
    return (
      <AppShell>
        <div className="max-w-3xl">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Import Teachers</h1>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Teacher imports are disabled in read-only demo mode.
          </div>
        </div>
      </AppShell>
    );
  }

  function clearImportState() {
    setCsvContent("");
    setHeaders([]);
    setPreviewRows([]);
    setMapping(DEFAULT_MAPPING);
    setJsonContent("");
    setJsonPreview(null);
    setResult(null);
    setUploadError("");
    setShowJsonExample(false);
    setCopyState("idle");
  }

  function handleFormatChange(nextFormat: ImportFormat) {
    if (nextFormat === format) return;
    setFormat(nextFormat);
    clearImportState();
    setStep("upload");
  }

  function handleCSVUpload(file: File) {
    setUploadError("");

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      setCsvContent(text);

      const parsed = Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        preview: 10,
      });

      setHeaders(parsed.meta.fields ?? []);
      setPreviewRows(parsed.data as Record<string, string>[]);

      // Auto-detect common column names
      const fields = parsed.meta.fields ?? [];
      const newMapping: ColumnMapping = {
        name: fields.find((f) => /^name$/i.test(f)) ?? null,
        email: fields.find((f) => /^email$/i.test(f)) ?? null,
        phone: fields.find((f) => /^phone|mobile|whatsapp/i.test(f)) ?? null,
        subjects: null,
        isTA: fields.find((f) => /^ta|assistant/i.test(f)) ?? null,
        scheduleColumns: {},
      };

      // Auto-detect schedule columns like "Monday P1", "Mon 1", etc.
      for (const col of fields) {
        for (const day of DAYS_OF_WEEK) {
          for (const period of IMPORT_PERIODS) {
            const dayLabel = DAY_LABELS[day];
            const dayShort = dayLabel.slice(0, 3);
            const patterns = [
              `${dayLabel} P${period}`,
              `${dayLabel} ${period}`,
              `${dayShort} P${period}`,
              `${dayShort} ${period}`,
              `${dayLabel}_P${period}`,
              `${dayLabel}_${period}`,
            ];
            if (
              patterns.some(
                (p) => col.toLowerCase() === p.toLowerCase()
              )
            ) {
              newMapping.scheduleColumns[col] = { day, period };
            }
          }
        }
      }

      setMapping(newMapping);
      setStep("map");
    };
    reader.onerror = () => {
      setUploadError("Failed to read CSV file.");
    };
    reader.readAsText(file);
  }

  function handleJSONUpload(file: File) {
    setUploadError("");

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      setJsonContent(text);

      try {
        const parsed = JSON.parse(text) as { teachers?: unknown[] };
        if (!Array.isArray(parsed.teachers)) {
          throw new Error("Missing top-level teachers array");
        }

        const teacherNames = parsed.teachers
          .map((teacher) => {
            if (!teacher || typeof teacher !== "object") return "";
            const maybeName = (teacher as { teacher_name?: unknown }).teacher_name;
            return typeof maybeName === "string" ? maybeName.trim() : "";
          })
          .filter(Boolean);

        const flaggedTeachers = parsed.teachers.filter((teacher) => {
          if (!teacher || typeof teacher !== "object") return true;
          const status = (teacher as { status?: unknown }).status;
          const errors = (teacher as { errors?: unknown }).errors;
          const hasErrors = Array.isArray(errors) && errors.length > 0;
          const failedStatus =
            typeof status === "string" && status.toLowerCase() !== "ok";
          return failedStatus || hasErrors;
        }).length;

        setJsonPreview({
          totalTeachers: parsed.teachers.length,
          teacherNames: teacherNames.slice(0, 8),
          flaggedTeachers,
        });
        setStep("preview");
      } catch (error) {
        setJsonPreview(null);
        setUploadError(
          error instanceof Error
            ? `Invalid JSON: ${error.message}`
            : "Invalid JSON file"
        );
      }
    };
    reader.onerror = () => {
      setUploadError("Failed to read JSON file.");
    };
    reader.readAsText(file);
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    clearImportState();

    if (format === "csv") {
      handleCSVUpload(file);
    } else {
      handleJSONUpload(file);
    }
  }

  function updateMapping(
    field: keyof Omit<ColumnMapping, "scheduleColumns">,
    value: string
  ) {
    setMapping((prev) => ({ ...prev, [field]: value || null }));
  }

  async function handleCopyJsonExample() {
    try {
      await navigator.clipboard.writeText(IDEAL_JSON_IMPORT_EXAMPLE_TEXT);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    } finally {
      window.setTimeout(() => setCopyState("idle"), 2000);
    }
  }

  async function handleImport() {
    setImporting(true);
    setUploadError("");

    try {
      const endpoint =
        format === "csv" ? "/api/teachers/import" : "/api/teachers/import-json";
      const payload =
        format === "csv"
          ? { csvContent, mapping, mode }
          : { jsonContent, mode };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Import failed");
      }

      setResult(data);
      setStep("result");
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : "Failed to import file"
      );
    } finally {
      setImporting(false);
    }
  }

  // Used fields that shouldn't appear in the schedule auto-detect
  const usedFields = [
    mapping.name,
    mapping.email,
    mapping.phone,
    mapping.subjects,
    mapping.isTA,
  ].filter((value): value is string => Boolean(value));
  const unmappedHeaders = headers.filter(
    (h) => !usedFields.includes(h) && !mapping.scheduleColumns[h]
  );
  const steps: Step[] =
    format === "csv"
      ? (["upload", "map", "result"] as Step[])
      : (["upload", "preview", "result"] as Step[]);

  return (
    <AppShell>
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/teachers" className="text-gray-400 hover:text-gray-600">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">Import Teachers</h1>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6">
        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-3">
          Import Format
        </p>
        <div className="flex gap-2">
          <button
            onClick={() => handleFormatChange("csv")}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
              format === "csv"
                ? "bg-blue-100 text-blue-800"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            CSV (Tabular)
          </button>
          <button
            onClick={() => handleFormatChange("json")}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
              format === "json"
                ? "bg-blue-100 text-blue-800"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            JSON (Weekly Availability)
          </button>
        </div>
      </div>

      {/* Step indicator */}
      <div className="flex gap-2 mb-6">
        {steps.map((s, i) => (
          <div
            key={s}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium ${
              step === s
                ? "bg-blue-100 text-blue-800"
                : "bg-gray-100 text-gray-500"
            }`}
          >
            <span>{i + 1}</span>
            <span className="capitalize">{s}</span>
          </div>
        ))}
      </div>

      {uploadError && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {uploadError}
        </div>
      )}

      {/* Step: Upload */}
      {step === "upload" && (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
          <Upload size={40} className="text-gray-400 mx-auto mb-4" />
          <p className="text-gray-600 mb-4">
            {format === "csv"
              ? "Upload a CSV file containing teacher information."
              : "Upload a teacher-weekly-availability.json file."}
          </p>
          {format === "json" && (
            <div className="max-w-3xl mx-auto mb-5 text-left rounded-lg border border-gray-200 bg-gray-50">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowJsonExample((prev) => !prev)}
                  className="text-sm font-semibold text-gray-900 hover:text-blue-700"
                >
                  {showJsonExample ? "Hide" : "Show"} Ideal JSON Example
                </button>
                <button
                  type="button"
                  onClick={handleCopyJsonExample}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 text-white hover:bg-blue-700"
                >
                  {copyState === "copied"
                    ? "Copied"
                    : copyState === "error"
                      ? "Copy failed"
                      : "Copy JSON"}
                </button>
              </div>
              <div className="px-4 py-3 text-xs text-gray-600 space-y-1">
                <p>
                  Use <code>schedule_profile_id</code> values:{" "}
                  <code>secondary</code>, <code>elementary</code>, <code>pre_k</code>.
                </p>
                <p>
                  <code>teacher_type</code> is recommended in new imports.
                </p>
                <p>
                  Rows with <code>status != ok</code> or non-empty <code>errors</code> may be skipped.
                </p>
              </div>
              {showJsonExample && (
                <div className="px-4 pb-4">
                  <pre className="bg-gray-900 text-gray-100 rounded-lg p-3 text-[11px] overflow-auto max-h-[24rem]">
                    <code>{IDEAL_JSON_IMPORT_EXAMPLE_TEXT}</code>
                  </pre>
                  <p className="mt-2 text-[11px] text-gray-500">
                    Includes one complete <code>elementary</code> sample and one complete <code>pre_k</code> sample.
                  </p>
                </div>
              )}
            </div>
          )}
          <label className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 cursor-pointer">
            <Upload size={16} />
            {format === "csv" ? "Choose CSV File" : "Choose JSON File"}
            <input
              type="file"
              accept={format === "csv" ? ".csv" : ".json,application/json"}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Step: Map */}
      {step === "map" && format === "csv" && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Map Columns
            </h2>
            <p className="text-sm text-gray-600 mb-4">
              Found {headers.length} columns and {previewRows.length}+ rows.
              Map your CSV columns to teacher fields. Map cannot-subjects only
              if your file explicitly includes substitute restrictions.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  { key: "name", label: "Name *" },
                  { key: "email", label: "Email" },
                  { key: "phone", label: "Phone" },
                  {
                    key: "subjects",
                    label: "Cannot Sub Subjects (comma-separated)",
                  },
                  { key: "isTA", label: "Teacher Assistant Flag" },
                ] as const
              ).map(({ key, label }) => (
                <div key={key}>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    {label}
                  </label>
                  <select
                    value={mapping[key] ?? ""}
                    onChange={(e) => updateMapping(key, e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  >
                    <option value="">-- Not mapped --</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Schedule column mapping */}
          {unmappedHeaders.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                Schedule Columns
              </h2>
              <p className="text-sm text-gray-600 mb-4">
                These unmapped columns may contain schedule data. Assign each to
                a day and period, or leave unmapped.
              </p>
              <div className="space-y-2">
                {unmappedHeaders.map((col) => {
                  const mapped = mapping.scheduleColumns[col];
                  return (
                    <div key={col} className="flex items-center gap-3">
                      <span className="text-sm font-medium text-gray-700 w-40 truncate">
                        {col}
                      </span>
                      <span className="text-xs text-gray-400 w-24 truncate">
                        e.g.: {previewRows[0]?.[col] ?? ""}
                      </span>
                      <select
                        value={mapped?.day ?? ""}
                        onChange={(e) => {
                          if (e.target.value) {
                            setMapping((prev) => ({
                              ...prev,
                              scheduleColumns: {
                                ...prev.scheduleColumns,
                                [col]: {
                                  day: e.target.value,
                                  period: mapped?.period ?? 1,
                                },
                              },
                            }));
                          } else {
                            setMapping((prev) => {
                              const next = { ...prev.scheduleColumns };
                              delete next[col];
                              return { ...prev, scheduleColumns: next };
                            });
                          }
                        }}
                        className="px-2 py-1 border border-gray-300 rounded text-sm"
                      >
                        <option value="">-- Day --</option>
                        {DAYS_OF_WEEK.map((d) => (
                          <option key={d} value={d}>
                            {DAY_LABELS[d]}
                          </option>
                        ))}
                      </select>
                      <select
                        value={mapped?.period ?? ""}
                        onChange={(e) => {
                          if (e.target.value) {
                            setMapping((prev) => ({
                              ...prev,
                              scheduleColumns: {
                                ...prev.scheduleColumns,
                                [col]: {
                                  day: mapped?.day ?? "monday",
                                  period: Number(e.target.value),
                                },
                              },
                            }));
                          }
                        }}
                        className="px-2 py-1 border border-gray-300 rounded text-sm"
                      >
                        <option value="">-- Period --</option>
                        {IMPORT_PERIODS.map((p) => (
                          <option key={p} value={p}>
                            P{p}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Preview */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 overflow-x-auto">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Preview (first {Math.min(5, previewRows.length)} rows)
            </h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  {headers.map((h) => (
                    <th
                      key={h}
                      className="p-2 border border-gray-200 bg-gray-50 text-left font-medium"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.slice(0, 5).map((row, i) => (
                  <tr key={i}>
                    {headers.map((h) => (
                      <td key={h} className="p-2 border border-gray-200 truncate max-w-[150px]">
                        {row[h]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => setStep("upload")}
              className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
            >
              Back
            </button>
            <div className="flex items-center gap-3 ml-auto">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="upsert">Create or Update</option>
                <option value="create">Create Only</option>
                <option value="update">Update Only</option>
              </select>
              <button
                onClick={handleImport}
                disabled={importing || !mapping.name}
                className="px-6 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {importing ? "Importing..." : "Import"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step: Preview (JSON) */}
      {step === "preview" && format === "json" && jsonPreview && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              JSON Preview
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              <div className="rounded-lg bg-gray-50 border border-gray-200 p-3">
                <div className="text-2xl font-bold text-gray-900">
                  {jsonPreview.totalTeachers}
                </div>
                <div className="text-xs text-gray-500">Teachers in file</div>
              </div>
              <div className="rounded-lg bg-gray-50 border border-gray-200 p-3">
                <div className="text-2xl font-bold text-gray-900">
                  {jsonPreview.teacherNames.length}
                </div>
                <div className="text-xs text-gray-500">Previewed names</div>
              </div>
              <div className="rounded-lg bg-gray-50 border border-gray-200 p-3">
                <div className="text-2xl font-bold text-amber-600">
                  {jsonPreview.flaggedTeachers}
                </div>
                <div className="text-xs text-gray-500">
                  Flagged by status/errors
                </div>
              </div>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-700 mb-2">
                Teacher names (first {jsonPreview.teacherNames.length})
              </p>
              {jsonPreview.teacherNames.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {jsonPreview.teacherNames.map((name) => (
                    <span
                      key={name}
                      className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">
                  No teacher names could be previewed.
                </p>
              )}
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => setStep("upload")}
              className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
            >
              Back
            </button>
            <div className="flex items-center gap-3 ml-auto">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as ImportMode)}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="upsert">Create or Update</option>
                <option value="create">Create Only</option>
                <option value="update">Update Only</option>
              </select>
              <button
                onClick={handleImport}
                disabled={importing || !jsonContent}
                className="px-6 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {importing ? "Importing..." : "Import"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step: Result */}
      {step === "result" && result && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Import Complete
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="text-center">
                <div className="text-2xl font-bold text-gray-900">
                  {result.total}
                </div>
                <div className="text-xs text-gray-500">Total Records</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-green-600">
                  {result.created}
                </div>
                <div className="text-xs text-gray-500">Created</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-blue-600">
                  {result.updated}
                </div>
                <div className="text-xs text-gray-500">Updated</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-amber-600">
                  {result.skipped.length + result.errors.length}
                </div>
                <div className="text-xs text-gray-500">Skipped/Errors</div>
              </div>
            </div>

            {result.skipped.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-medium text-gray-700 mb-2">
                  Skipped:
                </h3>
                <div className="space-y-1">
                  {result.skipped.map((s, i) => (
                    <div key={i} className="text-xs text-amber-700">
                      Row {s.row}: {s.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {result.errors.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-medium text-gray-700 mb-2">
                  Errors:
                </h3>
                <div className="space-y-1">
                  {result.errors.map((e, i) => (
                    <div key={i} className="text-xs text-red-700">
                      Row {e.row}: {e.error}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => {
                clearImportState();
                setStep("upload");
              }}
              className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
            >
              Import Another
            </button>
            <Link
              href="/teachers"
              className="px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700"
            >
              View Teachers
            </Link>
          </div>
        </div>
      )}
    </div>
    </AppShell>
  );
}
