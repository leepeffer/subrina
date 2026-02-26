#!/usr/bin/env node

import { createCliContext } from "./http";
import { runTeachersCommand } from "./commands/teachers";
import { runAbsencesCommand } from "./commands/absences";
import { runMatchingCommand } from "./commands/matching";
import { runAuthCommand } from "./commands/auth";
import { runAvailabilityCommand } from "./commands/availability";

interface ParsedArgs {
  positionals: string[];
  options: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const options: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const value = argv[i];
    if (!value.startsWith("--")) {
      positionals.push(value);
      continue;
    }

    const raw = value.slice(2);
    const eqIdx = raw.indexOf("=");
    if (eqIdx >= 0) {
      const key = raw.slice(0, eqIdx);
      const optionValue = raw.slice(eqIdx + 1);
      options[key] = optionValue;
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

  return { positionals, options };
}

function printUsage() {
  console.log(`Sub-Bot CLI

Usage:
  npm run cli -- <resource> <action> [options]

Resources and actions:
  teachers list [--search <text>] [--subject <name>] [--json]
  absences list [--date YYYY-MM-DD] [--status unassigned] [--json]
  absences create --teacher-id <id> --date YYYY-MM-DD --periods 1,2 --subject <subject> --class-name <class> [--notes <text>] [--json]
  absences upsert --teacher-id <id> --date YYYY-MM-DD --periods 1,2 --subject <subject> --class-name <class> [--notes <text>] [--json]
  absences assign --absence-id <id> --sub-teacher-id <id> --periods 1,2 [--json]
  matching run --date YYYY-MM-DD --periods 1,2 --subject <subject> --exclude-teacher-id <id> [--class-name <name>] [--json]
  availability list --date YYYY-MM-DD --periods 1,2 [--subject <subject>] [--exclude-teacher-id <id>] [--json]
  auth whoami [--json]

Global options:
  --base-url <url>   API base URL (default: SUBBOT_BASE_URL or http://localhost:3000)
  --token <token>    API token (default: SUBBOT_API_TOKEN)
  --json             Print raw JSON output`);
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  const [resource, action] = parsed.positionals;

  if (!resource || resource === "help" || parsed.options.help === true) {
    printUsage();
    return;
  }

  const tokenOption = parsed.options.token;
  const baseUrlOption = parsed.options["base-url"];
  const token =
    (typeof tokenOption === "string" ? tokenOption : process.env.SUBBOT_API_TOKEN) ??
    "";
  if (!token.trim()) {
    throw new Error(
      "Missing API token. Provide --token or set SUBBOT_API_TOKEN."
    );
  }

  const baseUrl =
    (typeof baseUrlOption === "string"
      ? baseUrlOption
      : process.env.SUBBOT_BASE_URL) ?? "http://localhost:3000";

  const ctx = createCliContext({
    baseUrl,
    token,
    asJson: parsed.options.json === true,
  });

  if (resource === "teachers") {
    await runTeachersCommand(ctx, action, parsed.options);
    return;
  }
  if (resource === "absences") {
    await runAbsencesCommand(ctx, action, parsed.options);
    return;
  }
  if (resource === "matching") {
    await runMatchingCommand(ctx, action, parsed.options);
    return;
  }
  if (resource === "availability") {
    await runAvailabilityCommand(ctx, action, parsed.options);
    return;
  }
  if (resource === "auth") {
    await runAuthCommand(ctx, action);
    return;
  }

  throw new Error(`Unknown resource "${resource}". Run with --help.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
