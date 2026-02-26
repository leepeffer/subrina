import { apiRequest, printResult, type CliContext } from "../http";
import {
  parsePeriods,
  requiredStringOption,
  optionalStringOption,
} from "./common";

interface RankedSub {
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

interface GroupedPeriodMatches {
  period: number;
  candidates: RankedSub[];
}

interface GroupedMatchingResult {
  date: string;
  subjectNeeded: string;
  excludeTeacherId: string;
  periods: GroupedPeriodMatches[];
}

export async function runMatchingCommand(
  ctx: CliContext,
  action: string | undefined,
  options: Record<string, string | boolean>
) {
  if (action !== "run") {
    throw new Error('Matching command supports only: "run"');
  }

  const date = requiredStringOption(options, "date");
  const periods = parsePeriods(requiredStringOption(options, "periods"));
  const subjectNeeded = requiredStringOption(options, "subject");
  const excludeTeacherId = requiredStringOption(options, "exclude-teacher-id");
  const className = optionalStringOption(options, "class-name");

  const periodMatches = await apiRequest<GroupedPeriodMatches[]>(
    ctx,
    "/api/matching/by-period",
    {
      method: "POST",
      body: {
        date,
        periods,
        subjectNeeded,
        excludeTeacherId,
        ...(className ? { className } : {}),
      },
    }
  );

  const groupedResult: GroupedMatchingResult = {
    date,
    subjectNeeded,
    excludeTeacherId,
    periods: periodMatches,
  };

  printResult(ctx, groupedResult, (result) => {
    if (result.periods.length === 0) {
      return "No matching substitutes found.";
    }

    return result.periods
      .map((entry) => {
        if (entry.candidates.length === 0) {
          return `Period ${entry.period}\n  No matching substitutes found.`;
        }
        const rankedLines = entry.candidates.map(
          (candidate, index) =>
            `  ${index + 1}. ${candidate.teacher.name} | score=${candidate.score} | week=${candidate.weekSubCount} | semester=${candidate.semesterSubCount}`
        );
        return `Period ${entry.period}\n${rankedLines.join("\n")}`;
      })
      .join("\n\n");
  });
}
