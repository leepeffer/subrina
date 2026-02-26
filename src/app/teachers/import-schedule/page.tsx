"use client";

import { useState } from "react";
import Link from "next/link";
import AppShell from "@/components/layout/AppShell";
import {
  ArrowLeft,
  Upload,
  FileText,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Wrench,
} from "lucide-react";
import { parseScheduleCSVFallback } from "@/lib/schedule-csv-parser";
import type { ParsedSchedule } from "@/lib/ai/types";
import { DAYS_OF_WEEK, DAY_LABELS, PERIODS } from "@/lib/constants";
import type { DayOfWeek, Period, ScheduleEntry } from "@/types";
import { useAppMode } from "@/components/layout/AppModeProvider";

type Step = "upload" | "preview" | "importing" | "result";

interface FilePreview {
  fileName: string;
  csvContent: string;
  parsed: ParsedSchedule;
  selected: boolean;
  expanded: boolean;
}

interface ImportFileResult {
  fileName: string;
  teacherName: string;
  success: boolean;
  action?: string;
  parserUsed?: string;
  confidence?: number;
  warnings?: string[];
  error?: string;
}

function MiniScheduleGrid({ schedule }: { schedule: ScheduleEntry[] }) {
  function getEntry(day: DayOfWeek, period: Period) {
    return schedule.find((e) => e.day === day && e.period === period);
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="p-1 border border-gray-200 bg-gray-100 text-left w-12">
              P
            </th>
            {DAYS_OF_WEEK.map((day) => (
              <th
                key={day}
                className="p-1 border border-gray-200 bg-gray-100 text-center"
              >
                {DAY_LABELS[day].slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERIODS.map((period) => (
            <tr key={period}>
              <td className="p-1 border border-gray-200 bg-gray-50 font-medium text-center">
                {period}
              </td>
              {DAYS_OF_WEEK.map((day) => {
                const entry = getEntry(day, period);
                return (
                  <td
                    key={`${day}-${period}`}
                    className={`p-1 border border-gray-200 text-center ${
                      entry ? "bg-blue-100 text-blue-800" : "bg-white"
                    }`}
                  >
                    {entry ? (
                      <span className="text-[10px] font-medium truncate block max-w-[80px]">
                        {entry.className}
                      </span>
                    ) : (
                      <span className="text-[10px] text-gray-300">-</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ImportSchedulePage() {
  const appMode = useAppMode();
  const [step, setStep] = useState<Step>("upload");
  const [files, setFiles] = useState<FilePreview[]>([]);
  const [results, setResults] = useState<ImportFileResult[]>([]);
  const [importProgress, setImportProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  if (appMode.demoReadOnly) {
    return (
      <AppShell>
        <div className="max-w-4xl">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Import Schedules</h1>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Schedule imports are disabled in read-only demo mode.
          </div>
        </div>
      </AppShell>
    );
  }

  function processFiles(fileList: FileList) {
    const newFiles: FilePreview[] = [];
    let loaded = 0;
    const total = fileList.length;

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (!file.name.endsWith(".csv")) continue;

      const reader = new FileReader();
      reader.onload = (evt) => {
        const csvContent = evt.target?.result as string;
        const parsed = parseScheduleCSVFallback(csvContent);

        newFiles.push({
          fileName: file.name,
          csvContent,
          parsed,
          selected: true,
          expanded: false,
        });

        loaded++;
        if (loaded === total || loaded === newFiles.length) {
          // Sort by teacher name
          newFiles.sort((a, b) =>
            a.parsed.teacherName.localeCompare(b.parsed.teacherName)
          );
          setFiles((prev) => [...prev, ...newFiles]);
          setStep("preview");
        }
      };
      reader.readAsText(file);
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    processFiles(fileList);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  }

  function toggleFile(index: number) {
    setFiles((prev) =>
      prev.map((f, i) => (i === index ? { ...f, selected: !f.selected } : f))
    );
  }

  function toggleExpand(index: number) {
    setFiles((prev) =>
      prev.map((f, i) => (i === index ? { ...f, expanded: !f.expanded } : f))
    );
  }

  function selectAll() {
    setFiles((prev) => prev.map((f) => ({ ...f, selected: true })));
  }

  function deselectAll() {
    setFiles((prev) => prev.map((f) => ({ ...f, selected: false })));
  }

  async function handleImport() {
    const selectedFiles = files.filter((f) => f.selected);
    if (selectedFiles.length === 0) return;

    setStep("importing");
    setImportProgress(0);
    const importResults: ImportFileResult[] = [];

    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      try {
        const res = await fetch("/api/teachers/import-schedule", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ csvContent: file.csvContent }),
        });
        const data = await res.json();

        if (res.ok) {
          importResults.push({
            fileName: file.fileName,
            teacherName: data.teacher?.name ?? file.parsed.teacherName,
            success: true,
            action: data.action,
            parserUsed: data.parserUsed,
            confidence: data.confidence,
            warnings: data.warnings,
          });
        } else {
          importResults.push({
            fileName: file.fileName,
            teacherName: file.parsed.teacherName,
            success: false,
            error: data.error ?? "Unknown error",
          });
        }
      } catch (err) {
        importResults.push({
          fileName: file.fileName,
          teacherName: file.parsed.teacherName,
          success: false,
          error: err instanceof Error ? err.message : "Network error",
        });
      }

      setImportProgress(((i + 1) / selectedFiles.length) * 100);
    }

    setResults(importResults);
    setStep("result");
  }

  const selectedCount = files.filter((f) => f.selected).length;
  const totalBusyPeriods = files
    .filter((f) => f.selected)
    .reduce((sum, f) => sum + f.parsed.schedule.length, 0);

  return (
    <AppShell>
    <div className="max-w-5xl">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/teachers" className="text-gray-400 hover:text-gray-600">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">
          Import Teacher Schedules
        </h1>
      </div>

      {/* Step indicator */}
      <div className="flex gap-2 mb-6">
        {(["upload", "preview", "result"] as const).map((s, i) => (
          <div
            key={s}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium ${
              step === s || (step === "importing" && s === "preview")
                ? "bg-blue-100 text-blue-800"
                : "bg-gray-100 text-gray-500"
            }`}
          >
            <span>{i + 1}</span>
            <span className="capitalize">{s}</span>
          </div>
        ))}
      </div>

      {/* Step: Upload */}
      {step === "upload" && (
        <div
          className={`bg-white rounded-xl border-2 border-dashed p-12 text-center transition-colors ${
            dragOver
              ? "border-blue-400 bg-blue-50"
              : "border-gray-300 hover:border-gray-400"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        >
          <Upload
            size={40}
            className={`mx-auto mb-4 ${
              dragOver ? "text-blue-500" : "text-gray-400"
            }`}
          />
          <p className="text-gray-600 mb-2">
            Upload one or more teacher schedule CSV files.
          </p>
          <p className="text-sm text-gray-400 mb-6">
            Each CSV should contain a single teacher&apos;s schedule (standard
            format). You can select multiple files at once.
          </p>
          <label className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 cursor-pointer">
            <Upload size={16} />
            Choose CSV Files
            <input
              type="file"
              accept=".csv"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Step: Preview */}
      {step === "preview" && (
        <div className="space-y-4">
          {/* Summary bar */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <span className="text-sm text-gray-600">
                <span className="font-semibold text-gray-900">
                  {files.length}
                </span>{" "}
                files loaded
              </span>
              <span className="text-sm text-gray-600">
                <span className="font-semibold text-blue-600">
                  {selectedCount}
                </span>{" "}
                selected
              </span>
              <span className="text-sm text-gray-600">
                <span className="font-semibold text-gray-900">
                  {totalBusyPeriods}
                </span>{" "}
                total busy periods
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={selectAll}
                className="px-3 py-1 text-xs text-blue-600 hover:bg-blue-50 rounded"
              >
                Select All
              </button>
              <button
                onClick={deselectAll}
                className="px-3 py-1 text-xs text-gray-600 hover:bg-gray-50 rounded"
              >
                Deselect All
              </button>
            </div>
          </div>

          {/* File list */}
          <div className="space-y-2">
            {files.map((file, index) => (
              <div
                key={index}
                className={`bg-white rounded-xl border transition-colors ${
                  file.selected
                    ? "border-blue-200 bg-blue-50/30"
                    : "border-gray-200 opacity-60"
                }`}
              >
                {/* File header row */}
                <div className="flex items-center gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={file.selected}
                    onChange={() => toggleFile(index)}
                    className="w-4 h-4 rounded border-gray-300 text-blue-600"
                  />
                  <FileText size={16} className="text-gray-400" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-gray-900">
                        {file.parsed.teacherName}
                      </span>
                      {file.parsed.gradeInfo && (
                        <span className="text-xs text-gray-500">
                          ({file.parsed.gradeInfo})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-gray-500">
                      <span>{file.fileName}</span>
                      <span>
                        {file.parsed.schedule.length} busy periods
                      </span>
                      <span>
                        {file.parsed.subjects.length} subjects
                      </span>
                    </div>
                  </div>
                  {file.parsed.warnings && file.parsed.warnings.length > 0 && (
                    <div className="flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-700 rounded text-xs">
                      <AlertTriangle size={12} />
                      {file.parsed.warnings.length} warning
                      {file.parsed.warnings.length > 1 ? "s" : ""}
                    </div>
                  )}
                  <button
                    onClick={() => toggleExpand(index)}
                    className="p-1 text-gray-400 hover:text-gray-600"
                  >
                    {file.expanded ? (
                      <ChevronUp size={16} />
                    ) : (
                      <ChevronDown size={16} />
                    )}
                  </button>
                </div>

                {/* Expanded details */}
                {file.expanded && (
                  <div className="px-4 pb-4 border-t border-gray-100 pt-3">
                    {/* Subjects */}
                    <div className="mb-3">
                      <span className="text-xs font-medium text-gray-600">
                        Subjects:{" "}
                      </span>
                      <span className="text-xs text-gray-500">
                        {file.parsed.subjects.join(", ") || "None detected"}
                      </span>
                    </div>

                    {/* Warnings */}
                    {file.parsed.warnings &&
                      file.parsed.warnings.length > 0 && (
                        <div className="mb-3 space-y-1">
                          {file.parsed.warnings.map((w, i) => (
                            <div
                              key={i}
                              className="text-xs text-amber-700 flex items-center gap-1"
                            >
                              <AlertTriangle size={10} />
                              {w}
                            </div>
                          ))}
                        </div>
                      )}

                    {/* Schedule grid */}
                    <MiniScheduleGrid schedule={file.parsed.schedule} />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Action buttons */}
          <div className="flex gap-3">
            <button
              onClick={() => {
                setFiles([]);
                setStep("upload");
              }}
              className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
            >
              Back
            </button>
            <label className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200 cursor-pointer">
              Add More Files
              <input
                type="file"
                accept=".csv"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <button
              onClick={handleImport}
              disabled={selectedCount === 0}
              className="ml-auto px-6 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2"
            >
              <Sparkles size={16} />
              Import {selectedCount} Teacher{selectedCount !== 1 ? "s" : ""}
            </button>
          </div>

          <p className="text-xs text-gray-400 text-center">
            Server-side import uses AI parsing (if configured) for more
            accurate results. The preview above uses the regex fallback parser.
          </p>
        </div>
      )}

      {/* Step: Importing */}
      {step === "importing" && (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <div className="w-full bg-gray-200 rounded-full h-3 mb-4 overflow-hidden">
            <div
              className="bg-blue-600 h-3 rounded-full transition-all duration-300"
              style={{ width: `${importProgress}%` }}
            />
          </div>
          <p className="text-gray-600">
            Importing teacher schedules... {Math.round(importProgress)}%
          </p>
          <p className="text-sm text-gray-400 mt-2">
            Each file is being parsed by AI for best accuracy.
          </p>
        </div>
      )}

      {/* Step: Result */}
      {step === "result" && (
        <div className="space-y-4">
          {/* Summary stats */}
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Import Complete
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              <div className="text-center">
                <div className="text-2xl font-bold text-gray-900">
                  {results.length}
                </div>
                <div className="text-xs text-gray-500">Total</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-green-600">
                  {results.filter((r) => r.success && r.action === "created").length}
                </div>
                <div className="text-xs text-gray-500">Created</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-blue-600">
                  {results.filter((r) => r.success && r.action === "updated").length}
                </div>
                <div className="text-xs text-gray-500">Updated</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-red-600">
                  {results.filter((r) => !r.success).length}
                </div>
                <div className="text-xs text-gray-500">Failed</div>
              </div>
            </div>
          </div>

          {/* Per-teacher results */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left px-4 py-2 font-medium text-gray-600">
                    Status
                  </th>
                  <th className="text-left px-4 py-2 font-medium text-gray-600">
                    Teacher
                  </th>
                  <th className="text-left px-4 py-2 font-medium text-gray-600">
                    File
                  </th>
                  <th className="text-left px-4 py-2 font-medium text-gray-600">
                    Parser
                  </th>
                  <th className="text-left px-4 py-2 font-medium text-gray-600">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i} className="border-b border-gray-100">
                    <td className="px-4 py-2">
                      {r.success ? (
                        <span className="flex items-center gap-1 text-green-600">
                          <CheckCircle2 size={14} />
                          {r.action}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-600">
                          <XCircle size={14} />
                          failed
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 font-medium">
                      {r.teacherName}
                    </td>
                    <td className="px-4 py-2 text-gray-500 text-xs">
                      {r.fileName}
                    </td>
                    <td className="px-4 py-2">
                      {r.parserUsed === "ai" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-50 text-purple-700 rounded text-xs">
                          <Sparkles size={10} />
                          AI
                          {r.confidence !== undefined &&
                            ` (${Math.round(r.confidence * 100)}%)`}
                        </span>
                      ) : r.parserUsed === "fallback" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 text-gray-600 rounded text-xs">
                          <Wrench size={10} />
                          Regex
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs text-gray-500">
                      {r.error && (
                        <span className="text-red-600">{r.error}</span>
                      )}
                      {r.warnings && r.warnings.length > 0 && (
                        <span className="text-amber-600">
                          {r.warnings.join("; ")}
                        </span>
                      )}
                      {!r.error &&
                        (!r.warnings || r.warnings.length === 0) &&
                        "OK"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Action buttons */}
          <div className="flex gap-3">
            <button
              onClick={() => {
                setFiles([]);
                setResults([]);
                setStep("upload");
              }}
              className="px-4 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200"
            >
              Import More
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
