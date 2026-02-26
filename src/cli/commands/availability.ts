import { apiRequest, printResult, type CliContext } from "../http";
import {
  optionalStringOption,
  parsePeriods,
  requiredStringOption,
} from "./common";

interface AvailabilityCandidate {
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

export async function runAvailabilityCommand(
  ctx: CliContext,
  action: string | undefined,
  options: Record<string, string | boolean>
) {
  if (action !== "list") {
    throw new Error('Availability command supports only: "list"');
  }

  const date = requiredStringOption(options, "date");
  const periods = parsePeriods(requiredStringOption(options, "periods"));
  const subjectNeeded = optionalStringOption(options, "subject");
  const excludeTeacherId = optionalStringOption(options, "exclude-teacher-id");
  const profile = optionalStringOption(options, "profile");

  const candidates = await apiRequest<AvailabilityCandidate[]>(
    ctx,
    "/api/availability",
    {
      method: "POST",
      body: {
        date,
        periods,
        ...(profile ? { profileId: profile } : {}),
        ...(subjectNeeded ? { subjectNeeded } : {}),
        ...(excludeTeacherId ? { excludeTeacherId } : {}),
      },
    }
  );

  printResult(ctx, candidates, (rows) => {
    if (rows.length === 0) return "No available teachers found.";
    return rows
      .slice(0, 10)
      .map(
        (row, index) =>
          `${index + 1}. ${row.teacher.name} | score=${row.score} | subjectMatch=${row.subjectMatch ? "yes" : "no"}`
      )
      .join("\n");
  });
}
