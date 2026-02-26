import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Period } from "@/types";

export interface CliGatewayAvailabilityResult {
  teacher: {
    id: string;
    name: string;
    email: string;
  };
  score: number;
  weekSubCount: number;
  semesterSubCount: number;
  flags: string[];
  subjectMatch: boolean;
}

export interface CliGatewayMatchingCandidate {
  teacher: {
    id: string;
    name: string;
    email: string;
  };
  score: number;
  weekSubCount: number;
  semesterSubCount: number;
  flags: string[];
}

export interface CliGatewayMatchingByPeriodResult {
  date: string;
  subjectNeeded: string;
  excludeTeacherId: string;
  periods: Array<{
    period: Period;
    candidates: CliGatewayMatchingCandidate[];
  }>;
}

interface CliGatewayAbsenceItem {
  id: string;
  teacherName: string;
  date: string;
  periods: number[];
  subjectNeeded: string;
  className: string;
}

interface CliGatewayUpsertResponse {
  action: "created" | "updated";
  absence: CliGatewayAbsenceItem;
}

interface CliGatewayAssignResponse {
  id: string;
  assignments: Array<{
    id: string;
    subTeacherId: string;
    subTeacherName: string;
    periods: number[];
    status: string;
  }>;
}

type CliCommandName =
  | "teachers:list"
  | "absences:upsert"
  | "absences:assign"
  | "availability:list"
  | "matching:run";

const ALLOWLIST = new Set<CliCommandName>([
  "teachers:list",
  "absences:upsert",
  "absences:assign",
  "availability:list",
  "matching:run",
]);

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_OUTPUT_BYTES = 200_000;

interface CliGatewayRuntime {
  command: string;
  prefixArgs: string[];
  baseUrl: string;
  token: string;
  timeoutMs: number;
  maxOutputBytes: number;
}

interface SpawnResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

type SpawnRunner = (
  command: string,
  args: string[],
  options: {
    timeout: number;
    maxBuffer: number;
    env: Record<string, string | undefined>;
  }
) => SpawnResult;

function resolveBaseUrl(): string {
  const configured = process.env.SUBBOT_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  if (process.env.NODE_ENV === "production") {
    const appBase = process.env.APP_BASE_URL?.trim();
    if (!appBase) {
      throw new Error("Missing APP_BASE_URL in production for CLI gateway.");
    }
    return appBase.replace(/\/+$/, "");
  }

  return "http://localhost:3000";
}

function resolveToken(): string {
  const token =
    process.env.SUBRINA_AGENT_API_TOKEN?.trim() ||
    process.env.TELEGRAM_AGENT_API_TOKEN?.trim() ||
    "";

  if (!token) {
    throw new Error(
      "Missing CLI agent token. Set SUBRINA_AGENT_API_TOKEN or TELEGRAM_AGENT_API_TOKEN."
    );
  }
  return token;
}

function resolveCliCommand(): { command: string; prefixArgs: string[] } {
  const distCliEntry = path.join(process.cwd(), "dist-cli/cli/index.js");
  if (existsSync(distCliEntry)) {
    return {
      command: process.execPath,
      prefixArgs: [distCliEntry],
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Compiled CLI entry not found at dist-cli/cli/index.js. Run npm run build:cli during deployment."
    );
  }

  const sourceCliEntry = path.join(process.cwd(), "src/cli/index.ts");
  return {
    command: "npx",
    prefixArgs: ["tsx", sourceCliEntry],
  };
}

function defaultSpawnRunner(
  command: string,
  args: string[],
  options: {
    timeout: number;
    maxBuffer: number;
    env: Record<string, string | undefined>;
  }
): SpawnResult {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: options.timeout,
    maxBuffer: options.maxBuffer,
    env: {
      ...process.env,
      ...options.env,
    },
  });

  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    ...(result.error ? { error: result.error } : {}),
  };
}

function parseJsonOutput<T>(output: string): T {
  const trimmed = output.trim();
  if (!trimmed) {
    throw new Error("CLI returned empty output.");
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fallbackStart = Math.max(
      trimmed.lastIndexOf("\n{"),
      trimmed.lastIndexOf("\n[")
    );
    if (fallbackStart >= 0) {
      const candidate = trimmed.slice(fallbackStart + 1);
      return JSON.parse(candidate) as T;
    }
    throw new Error(`CLI returned non-JSON output: ${trimmed.slice(0, 200)}`);
  }
}

function requiredString(value: string, name: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Missing required ${name}.`);
  }
  return trimmed;
}

export class AgentCliGateway {
  private readonly runtime: CliGatewayRuntime;
  private readonly spawnRunner: SpawnRunner;

  constructor(
    runtime: CliGatewayRuntime,
    spawnRunner: SpawnRunner = defaultSpawnRunner
  ) {
    this.runtime = runtime;
    this.spawnRunner = spawnRunner;
  }

  static create(): AgentCliGateway {
    const { command, prefixArgs } = resolveCliCommand();
    const runtime: CliGatewayRuntime = {
      command,
      prefixArgs,
      baseUrl: resolveBaseUrl(),
      token: resolveToken(),
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
    };
    return new AgentCliGateway(runtime);
  }

  static createWithToken(token: string): AgentCliGateway {
    const { command, prefixArgs } = resolveCliCommand();
    const runtime: CliGatewayRuntime = {
      command,
      prefixArgs,
      baseUrl: resolveBaseUrl(),
      token: requiredString(token, "cli token"),
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
    };
    return new AgentCliGateway(runtime);
  }

  runAllowlisted<T>(name: CliCommandName, args: string[]): T {
    if (!ALLOWLIST.has(name)) {
      throw new Error(`CLI command "${name}" is not allowlisted.`);
    }

    const fullArgs = [
      ...this.runtime.prefixArgs,
      ...args,
      "--json",
      "--base-url",
      this.runtime.baseUrl,
      "--token",
      this.runtime.token,
    ];

    const started = Date.now();
    const result = this.spawnRunner(this.runtime.command, fullArgs, {
      timeout: this.runtime.timeoutMs,
      maxBuffer: this.runtime.maxOutputBytes,
      env: {
        SUBBOT_BASE_URL: this.runtime.baseUrl,
        SUBBOT_API_TOKEN: this.runtime.token,
      },
    });
    const duration = Date.now() - started;

    if (result.error) {
      const timeoutMessage =
        result.error.message?.includes("ETIMEDOUT") ||
        result.error.message?.includes("timed out")
          ? ` (timeout ${this.runtime.timeoutMs}ms)`
          : "";
      throw new Error(
        `CLI command ${name} failed${timeoutMessage}: ${result.error.message}`
      );
    }

    if (result.status !== 0) {
      const message = (result.stderr || result.stdout || "Unknown CLI failure")
        .trim()
        .slice(0, 400);
      throw new Error(
        `CLI command ${name} exited with ${result.status}: ${message}`
      );
    }

    if (result.stdout.length > this.runtime.maxOutputBytes) {
      throw new Error(`CLI command ${name} exceeded output limit.`);
    }

    console.log(
      `[Agent CLI Gateway] ${name} success in ${duration}ms (stdout=${result.stdout.length}b)`
    );

    return parseJsonOutput<T>(result.stdout);
  }

  teachersList(search?: string) {
    const args = ["teachers", "list"];
    if (search?.trim()) {
      args.push("--search", search.trim());
    }
    return this.runAllowlisted<Array<{ id: string; name: string }>>(
      "teachers:list",
      args
    );
  }

  absencesUpsert(input: {
    teacherId: string;
    date: string;
    periods: Period[];
    subject: string;
    className: string;
    notes?: string;
  }) {
    const args = [
      "absences",
      "upsert",
      "--teacher-id",
      requiredString(input.teacherId, "teacherId"),
      "--date",
      requiredString(input.date, "date"),
      "--periods",
      input.periods.join(","),
      "--subject",
      requiredString(input.subject, "subject"),
      "--class-name",
      requiredString(input.className, "className"),
    ];
    if (input.notes?.trim()) {
      args.push("--notes", input.notes.trim());
    }

    return this.runAllowlisted<CliGatewayUpsertResponse>("absences:upsert", args);
  }

  absencesAssign(input: {
    absenceId: string;
    subTeacherId: string;
    periods: Period[];
  }) {
    const args = [
      "absences",
      "assign",
      "--absence-id",
      requiredString(input.absenceId, "absenceId"),
      "--sub-teacher-id",
      requiredString(input.subTeacherId, "subTeacherId"),
      "--periods",
      input.periods.join(","),
    ];
    return this.runAllowlisted<CliGatewayAssignResponse>("absences:assign", args);
  }

  availabilityList(input: {
    date: string;
    periods: Period[];
    profile?: string;
    subject?: string;
    excludeTeacherId?: string;
  }) {
    const args = [
      "availability",
      "list",
      "--date",
      requiredString(input.date, "date"),
      "--periods",
      input.periods.join(","),
    ];
    if (input.subject?.trim()) {
      args.push("--subject", input.subject.trim());
    }
    if (input.profile?.trim()) {
      args.push("--profile", input.profile.trim());
    }
    if (input.excludeTeacherId?.trim()) {
      args.push("--exclude-teacher-id", input.excludeTeacherId.trim());
    }

    return this.runAllowlisted<CliGatewayAvailabilityResult[]>(
      "availability:list",
      args
    );
  }

  matchingRun(input: {
    date: string;
    periods: Period[];
    subject: string;
    excludeTeacherId: string;
    className?: string;
  }): CliGatewayMatchingByPeriodResult {
    const args = [
      "matching",
      "run",
      "--date",
      requiredString(input.date, "date"),
      "--periods",
      input.periods.join(","),
      "--subject",
      requiredString(input.subject, "subject"),
      "--exclude-teacher-id",
      requiredString(input.excludeTeacherId, "excludeTeacherId"),
    ];
    if (input.className?.trim()) {
      args.push("--class-name", input.className.trim());
    }

    return this.runAllowlisted<CliGatewayMatchingByPeriodResult>("matching:run", args);
  }
}

// Backward-compatible alias for Telegram imports/tests.
export const TelegramCliGateway = AgentCliGateway;
