import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

type ImportMode = "upsert" | "create" | "update";

interface ParsedArgs {
  options: Record<string, string | boolean>;
}

interface WeeklyAvailabilityTime {
  start_time_24?: string;
  end_time_24?: string;
}

interface WeeklyAvailabilityPeriod {
  time?: WeeklyAvailabilityTime;
}

interface WeeklyAvailabilityTeacher {
  teacher_id?: string;
  teacher_name?: string;
  schedule_profile_id?: string;
  teacher_type?: string;
  periods?: WeeklyAvailabilityPeriod[];
  [key: string]: unknown;
}

interface WeeklyAvailabilityPayload {
  teachers: WeeklyAvailabilityTeacher[];
  [key: string]: unknown;
}

interface ImportApiResult {
  created: number;
  updated: number;
  skipped: { row: number; reason: string }[];
  errors: { row: number; error: string }[];
  total: number;
}

interface TeacherRecord {
  id: string;
  externalTeacherId?: string;
  name?: string;
  scheduleProfileId?: string;
  schedule?: unknown[];
  teacherType?: string;
  [key: string]: unknown;
}

interface VerificationResult {
  ok: boolean;
  failures: string[];
  summary: {
    expectedTeacherIds: string[];
    foundTeacherIds: string[];
    missingTeacherIds: string[];
    duplicateTeacherIds: string[];
    expectedProfileCounts: {
      elementary: number;
      secondary: number;
    };
    actualProfileCounts: {
      elementary: number;
      secondary: number;
    };
    emptyScheduleTeacherIds: string[];
  };
}

const DEFAULT_SPECIALS_FILE =
  "/Users/leepeffer/Downloads/cleaned-output/specials-csv/teacher-weekly-availability-specials.json";
const DEFAULT_SECONDARY_FILE =
  "/Users/leepeffer/Downloads/cleaned-output/specials-csv/teacher-weekly-availability.json";

function parseArgs(argv: string[]): ParsedArgs {
  const options: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;

    const raw = token.slice(2);
    const eqIndex = raw.indexOf("=");
    if (eqIndex >= 0) {
      const key = raw.slice(0, eqIndex);
      const value = raw.slice(eqIndex + 1);
      options[key] = value;
      continue;
    }

    const key = raw;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      options[key] = next;
      i += 1;
    } else {
      options[key] = true;
    }
  }

  return { options };
}

function usage(): string {
  return [
    "Usage:",
    "  tsx scripts/import-specials-teachers-one-time.ts --base-url <url> --token <token> [options]",
    "",
    "Required when using --execute:",
    "  --base-url <url>    API base URL (for example https://staging.example.com)",
    "  --token <token>     API bearer token",
    "",
    "Options:",
    `  --specials-file <path>      Defaults to ${DEFAULT_SPECIALS_FILE}`,
    `  --secondary-file <path>     Defaults to ${DEFAULT_SECONDARY_FILE}`,
    "  --mode <upsert|create|update>  Defaults to upsert",
    "  --env <label>               Defaults to staging",
    "  --output-dir <path>         Defaults to a timestamped /tmp folder",
    "  --expect-specials-count <n> Defaults to 7",
    "  --expect-secondary-count <n> Defaults to 2",
    "  --execute                   Performs backup/import/verification API calls",
    "  --help                      Prints this message",
  ].join("\n");
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

function parseIntOption(name: string, value: string | boolean | undefined): number {
  if (typeof value !== "string") {
    throw new Error(`Missing required numeric option --${name}`);
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid numeric value for --${name}: "${value}"`);
  }
  return parsed;
}

function parseMode(value: string | boolean | undefined): ImportMode {
  if (typeof value !== "string") return "upsert";
  if (value === "upsert" || value === "create" || value === "update") return value;
  throw new Error(`Invalid --mode value "${value}". Use upsert, create, or update.`);
}

async function readJsonFile(filePath: string): Promise<WeeklyAvailabilityPayload> {
  const raw = await readFile(filePath, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Failed to parse JSON at ${filePath}: ${
        error instanceof Error ? error.message : "Unknown parse error"
      }`
    );
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as WeeklyAvailabilityPayload).teachers)) {
    throw new Error(`Invalid payload at ${filePath}: missing top-level teachers array`);
  }

  return parsed as WeeklyAvailabilityPayload;
}

function getBellWindow(teacher: WeeklyAvailabilityTeacher): { start: string; end: string } {
  const periods = Array.isArray(teacher.periods) ? teacher.periods : [];
  const first = periods[0];
  const last = periods[periods.length - 1];
  const start = first?.time?.start_time_24?.trim() ?? "";
  const end = last?.time?.end_time_24?.trim() ?? "";
  return { start, end };
}

function profileFromBellWindow(window: { start: string; end: string }): "elementary" | "secondary" {
  if (window.start === "08:00" && window.end === "15:20") return "elementary";
  if (window.start === "08:13" && window.end === "15:25") return "secondary";
  throw new Error(
    `Unsupported bell window ${window.start || "?"}-${window.end || "?"}. Expected 08:00-15:20 or 08:13-15:25.`
  );
}

function normalizeTeachersForSpecialsImport(
  payload: WeeklyAvailabilityPayload
): WeeklyAvailabilityPayload {
  const normalizedTeachers = payload.teachers.map((teacher, index) => {
    const teacherName = typeof teacher.teacher_name === "string" ? teacher.teacher_name : `row ${index + 1}`;
    const teacherId = typeof teacher.teacher_id === "string" ? teacher.teacher_id.trim() : "";
    if (!teacherId) {
      throw new Error(`Teacher "${teacherName}" is missing teacher_id`);
    }

    const bellWindow = getBellWindow(teacher);
    const scheduleProfileId = profileFromBellWindow(bellWindow);

    return {
      ...teacher,
      schedule_profile_id: scheduleProfileId,
      teacher_type: "specials_teacher",
    };
  });

  return {
    ...payload,
    teachers: normalizedTeachers,
  };
}

function mergeTeacherIds(
  specialsPayload: WeeklyAvailabilityPayload,
  secondaryPayload: WeeklyAvailabilityPayload
): string[] {
  const ids = [
    ...specialsPayload.teachers.map((teacher) => String(teacher.teacher_id ?? "").trim()),
    ...secondaryPayload.teachers.map((teacher) => String(teacher.teacher_id ?? "").trim()),
  ].filter(Boolean);
  return ids;
}

function assertNoDuplicateTeacherIds(teacherIds: string[]): void {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  teacherIds.forEach((id) => {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  });
  if (duplicates.size > 0) {
    throw new Error(
      `Duplicate teacher_id values across input files: ${Array.from(duplicates).sort().join(", ")}`
    );
  }
}

function assertNormalizedTeachers(
  payload: WeeklyAvailabilityPayload,
  label: string,
  expectedCount: number
): void {
  if (payload.teachers.length !== expectedCount) {
    throw new Error(
      `${label} teacher count mismatch. Expected ${expectedCount}, got ${payload.teachers.length}`
    );
  }

  payload.teachers.forEach((teacher, index) => {
    const row = index + 1;
    const teacherId = String(teacher.teacher_id ?? "").trim();
    const profile = String(teacher.schedule_profile_id ?? "").trim();
    const type = String(teacher.teacher_type ?? "").trim();
    if (!teacherId) throw new Error(`${label} row ${row}: missing teacher_id`);
    if (!profile) throw new Error(`${label} row ${row}: missing schedule_profile_id`);
    if (!["elementary", "secondary"].includes(profile)) {
      throw new Error(`${label} row ${row}: unsupported schedule_profile_id "${profile}"`);
    }
    if (type !== "specials_teacher") {
      throw new Error(`${label} row ${row}: teacher_type must be specials_teacher`);
    }
  });
}

async function apiRequest<T>(params: {
  baseUrl: string;
  token: string;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
}): Promise<T> {
  const response = await fetch(new URL(params.path, `${normalizeBaseUrl(params.baseUrl)}/`), {
    method: params.method ?? "GET",
    headers: {
      Authorization: `Bearer ${params.token}`,
      ...(params.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(params.body ? { body: JSON.stringify(params.body) } : {}),
  });

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    throw new Error(
      `[${response.status}] ${params.method ?? "GET"} ${params.path}: ${
        typeof payload === "string" ? payload : JSON.stringify(payload)
      }`
    );
  }

  return payload as T;
}

function verifyImportResponses(results: ImportApiResult[]): string[] {
  const failures: string[] = [];
  results.forEach((result, index) => {
    const importLabel = `import ${index + 1}`;
    if (result.errors.length > 0) {
      failures.push(`${importLabel}: errors present (${result.errors.length})`);
    }
    const profileSkips = result.skipped.filter((skip) =>
      /schedule profile|profile/i.test(skip.reason)
    );
    if (profileSkips.length > 0) {
      failures.push(`${importLabel}: profile-related skips present (${profileSkips.length})`);
    }
  });
  return failures;
}

function verifyPostImportTeachers(params: {
  teachers: TeacherRecord[];
  expectedTeacherIds: string[];
  expectedElementaryCount: number;
  expectedSecondaryCount: number;
}): VerificationResult {
  const expectedSet = new Set(params.expectedTeacherIds);
  const matched = params.teachers.filter(
    (teacher) =>
      typeof teacher.externalTeacherId === "string" &&
      expectedSet.has(teacher.externalTeacherId)
  );

  const foundTeacherIds = matched
    .map((teacher) => teacher.externalTeacherId as string)
    .sort();
  const foundSet = new Set(foundTeacherIds);
  const missingTeacherIds = Array.from(expectedSet).filter((id) => !foundSet.has(id)).sort();

  const duplicateTeacherIds = Array.from(
    foundTeacherIds.reduce((dups, id, idx, arr) => {
      if (idx > 0 && arr[idx - 1] === id) dups.add(id);
      return dups;
    }, new Set<string>())
  ).sort();

  const actualElementaryCount = matched.filter(
    (teacher) => teacher.scheduleProfileId === "elementary"
  ).length;
  const actualSecondaryCount = matched.filter(
    (teacher) => teacher.scheduleProfileId === "secondary"
  ).length;

  const emptyScheduleTeacherIds = matched
    .filter((teacher) => !Array.isArray(teacher.schedule) || teacher.schedule.length === 0)
    .map((teacher) => teacher.externalTeacherId as string)
    .sort();

  const failures: string[] = [];
  if (missingTeacherIds.length > 0) {
    failures.push(`Missing imported teachers by externalTeacherId: ${missingTeacherIds.join(", ")}`);
  }
  if (duplicateTeacherIds.length > 0) {
    failures.push(`Duplicate externalTeacherId values found: ${duplicateTeacherIds.join(", ")}`);
  }
  if (actualElementaryCount !== params.expectedElementaryCount) {
    failures.push(
      `Elementary profile count mismatch. Expected ${params.expectedElementaryCount}, got ${actualElementaryCount}`
    );
  }
  if (actualSecondaryCount !== params.expectedSecondaryCount) {
    failures.push(
      `Secondary profile count mismatch. Expected ${params.expectedSecondaryCount}, got ${actualSecondaryCount}`
    );
  }
  if (emptyScheduleTeacherIds.length > 0) {
    failures.push(`Imported teachers with empty schedules: ${emptyScheduleTeacherIds.join(", ")}`);
  }

  return {
    ok: failures.length === 0,
    failures,
    summary: {
      expectedTeacherIds: [...params.expectedTeacherIds].sort(),
      foundTeacherIds,
      missingTeacherIds,
      duplicateTeacherIds,
      expectedProfileCounts: {
        elementary: params.expectedElementaryCount,
        secondary: params.expectedSecondaryCount,
      },
      actualProfileCounts: {
        elementary: actualElementaryCount,
        secondary: actualSecondaryCount,
      },
      emptyScheduleTeacherIds,
    },
  };
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.options.help === true) {
    console.log(usage());
    return;
  }

  const envLabel =
    typeof parsed.options.env === "string" && parsed.options.env.trim()
      ? parsed.options.env.trim()
      : "staging";
  const mode = parseMode(parsed.options.mode);
  const specialsFile =
    typeof parsed.options["specials-file"] === "string"
      ? parsed.options["specials-file"]
      : DEFAULT_SPECIALS_FILE;
  const secondaryFile =
    typeof parsed.options["secondary-file"] === "string"
      ? parsed.options["secondary-file"]
      : DEFAULT_SECONDARY_FILE;
  const expectedSpecialsCount =
    parsed.options["expect-specials-count"] === undefined
      ? 7
      : parseIntOption("expect-specials-count", parsed.options["expect-specials-count"]);
  const expectedSecondaryCount =
    parsed.options["expect-secondary-count"] === undefined
      ? 2
      : parseIntOption("expect-secondary-count", parsed.options["expect-secondary-count"]);
  const execute = parsed.options.execute === true;

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputDir =
    typeof parsed.options["output-dir"] === "string" && parsed.options["output-dir"].trim()
      ? parsed.options["output-dir"].trim()
      : path.join(os.tmpdir(), "sub-bot-specials-import", `${timestamp}-${envLabel}`);

  await mkdir(outputDir, { recursive: true });

  const rawSpecials = await readJsonFile(specialsFile);
  const rawSecondary = await readJsonFile(secondaryFile);
  const normalizedSpecials = normalizeTeachersForSpecialsImport(rawSpecials);
  const normalizedSecondary = normalizeTeachersForSpecialsImport(rawSecondary);

  assertNormalizedTeachers(normalizedSpecials, "specials file", expectedSpecialsCount);
  assertNormalizedTeachers(normalizedSecondary, "secondary file", expectedSecondaryCount);

  const combinedTeacherIds = mergeTeacherIds(normalizedSpecials, normalizedSecondary);
  assertNoDuplicateTeacherIds(combinedTeacherIds);

  const expectedElementaryCount =
    normalizedSpecials.teachers.filter((t) => t.schedule_profile_id === "elementary").length +
    normalizedSecondary.teachers.filter((t) => t.schedule_profile_id === "elementary").length;
  const expectedSecondaryCountResolved =
    normalizedSpecials.teachers.filter((t) => t.schedule_profile_id === "secondary").length +
    normalizedSecondary.teachers.filter((t) => t.schedule_profile_id === "secondary").length;

  const normalizedSpecialsPath = path.join(outputDir, "normalized-specials.json");
  const normalizedSecondaryPath = path.join(outputDir, "normalized-secondary.json");
  const preflightPath = path.join(outputDir, "preflight.json");

  await writeFile(normalizedSpecialsPath, `${JSON.stringify(normalizedSpecials, null, 2)}\n`, "utf8");
  await writeFile(normalizedSecondaryPath, `${JSON.stringify(normalizedSecondary, null, 2)}\n`, "utf8");
  await writeFile(
    preflightPath,
    `${JSON.stringify(
      {
        env: envLabel,
        mode,
        specialsFile,
        secondaryFile,
        normalizedSpecialsPath,
        normalizedSecondaryPath,
        combinedTeacherIds: [...combinedTeacherIds].sort(),
        counts: {
          specials: normalizedSpecials.teachers.length,
          secondary: normalizedSecondary.teachers.length,
          elementaryProfile: expectedElementaryCount,
          secondaryProfile: expectedSecondaryCountResolved,
        },
      },
      null,
      2
    )}\n`,
    "utf8"
  );

  console.log(`Preflight complete. Output directory: ${outputDir}`);
  console.log(`- ${normalizedSpecialsPath}`);
  console.log(`- ${normalizedSecondaryPath}`);
  console.log(`- ${preflightPath}`);

  if (!execute) {
    console.log("\nDry run only. Re-run with --execute to perform backup, import, and verification.");
    return;
  }

  const baseUrl =
    typeof parsed.options["base-url"] === "string" ? parsed.options["base-url"].trim() : "";
  const token =
    typeof parsed.options.token === "string"
      ? parsed.options.token.trim()
      : process.env.SUBBOT_API_TOKEN?.trim() ?? "";

  if (!baseUrl) {
    throw new Error("Missing required option --base-url when using --execute");
  }
  if (!token) {
    throw new Error("Missing API token. Provide --token or set SUBBOT_API_TOKEN.");
  }

  const backup = await apiRequest<TeacherRecord[]>({
    baseUrl,
    token,
    path: "/api/teachers",
  });
  const backupPath = path.join(outputDir, `teachers-backup-${envLabel}.json`);
  await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`, "utf8");
  console.log(`Backup saved: ${backupPath}`);

  const importOne = await apiRequest<ImportApiResult>({
    baseUrl,
    token,
    path: "/api/teachers/import-json",
    method: "POST",
    body: {
      jsonContent: JSON.stringify(normalizedSpecials),
      mode,
    },
  });
  const importOnePath = path.join(outputDir, "import-result-1.json");
  await writeFile(importOnePath, `${JSON.stringify(importOne, null, 2)}\n`, "utf8");
  console.log(`Import result 1 saved: ${importOnePath}`);

  const importTwo = await apiRequest<ImportApiResult>({
    baseUrl,
    token,
    path: "/api/teachers/import-json",
    method: "POST",
    body: {
      jsonContent: JSON.stringify(normalizedSecondary),
      mode,
    },
  });
  const importTwoPath = path.join(outputDir, "import-result-2.json");
  await writeFile(importTwoPath, `${JSON.stringify(importTwo, null, 2)}\n`, "utf8");
  console.log(`Import result 2 saved: ${importTwoPath}`);

  const responseFailures = verifyImportResponses([importOne, importTwo]);

  const teachersAfterImport = await apiRequest<TeacherRecord[]>({
    baseUrl,
    token,
    path: "/api/teachers",
  });
  const postImportPath = path.join(outputDir, `teachers-after-${envLabel}.json`);
  await writeFile(postImportPath, `${JSON.stringify(teachersAfterImport, null, 2)}\n`, "utf8");
  console.log(`Post-import snapshot saved: ${postImportPath}`);

  const postImportVerification = verifyPostImportTeachers({
    teachers: teachersAfterImport,
    expectedTeacherIds: combinedTeacherIds,
    expectedElementaryCount,
    expectedSecondaryCount: expectedSecondaryCountResolved,
  });
  const verification: VerificationResult = {
    ...postImportVerification,
    failures: [...responseFailures, ...postImportVerification.failures],
    ok: responseFailures.length === 0 && postImportVerification.ok,
  };

  const verificationPath = path.join(outputDir, "verification.json");
  await writeFile(verificationPath, `${JSON.stringify(verification, null, 2)}\n`, "utf8");
  console.log(`Verification report saved: ${verificationPath}`);

  if (!verification.ok) {
    throw new Error(
      `Import verification failed:\n- ${verification.failures.join("\n- ")}\nRollback source: ${backupPath}`
    );
  }

  console.log("Import and verification completed successfully.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
