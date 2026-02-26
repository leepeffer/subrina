import { apiRequest, printResult, type CliContext } from "../http";
import {
  parsePeriods,
  requiredStringOption,
  optionalStringOption,
} from "./common";

interface AbsenceListItem {
  id: string;
  teacherName: string;
  date: string;
  periods: number[];
  subjectNeeded: string;
  className: string;
}

interface AssignmentResponse {
  id: string;
  assignments: {
    id: string;
    subTeacherId: string;
    subTeacherName: string;
    periods: number[];
    status: string;
  }[];
}

interface UpsertResponse {
  action: "created" | "updated";
  absence: AbsenceListItem;
}

export async function runAbsencesCommand(
  ctx: CliContext,
  action: string | undefined,
  options: Record<string, string | boolean>
) {
  if (action === "list") {
    const date = optionalStringOption(options, "date");
    const status = optionalStringOption(options, "status");
    const absences = await apiRequest<AbsenceListItem[]>(ctx, "/api/absences", {
      query: { date, status },
    });
    printResult(ctx, absences, (rows) => {
      if (rows.length === 0) return "No absences found.";
      return rows
        .map(
          (absence) =>
            `${absence.id} | ${absence.date} | ${absence.teacherName} | P${absence.periods.join(
              ",P"
            )} | ${absence.subjectNeeded}`
        )
        .join("\n");
    });
    return;
  }

  if (action === "create") {
    const teacherId = requiredStringOption(options, "teacher-id");
    const date = requiredStringOption(options, "date");
    const periodsRaw = requiredStringOption(options, "periods");
    const subjectNeeded = requiredStringOption(options, "subject");
    const className = requiredStringOption(options, "class-name");
    const notes = optionalStringOption(options, "notes") ?? "";
    const periods = parsePeriods(periodsRaw);

    const created = await apiRequest<AbsenceListItem>(ctx, "/api/absences", {
      method: "POST",
      body: {
        teacherId,
        date,
        periods,
        subjectNeeded,
        className,
        notes,
      },
    });

    printResult(ctx, created, (absence) => {
      return `Created absence ${absence.id} for ${absence.teacherName} on ${absence.date}.`;
    });
    return;
  }

  if (action === "upsert") {
    const teacherId = requiredStringOption(options, "teacher-id");
    const date = requiredStringOption(options, "date");
    const periodsRaw = requiredStringOption(options, "periods");
    const subjectNeeded = requiredStringOption(options, "subject");
    const className = requiredStringOption(options, "class-name");
    const notes = optionalStringOption(options, "notes") ?? "";
    const periods = parsePeriods(periodsRaw);

    const upserted = await apiRequest<UpsertResponse>(
      ctx,
      "/api/absences/upsert",
      {
        method: "POST",
        body: {
          teacherId,
          date,
          periods,
          subjectNeeded,
          className,
          notes,
        },
      }
    );

    printResult(ctx, upserted, (result) => {
      return `${result.action.toUpperCase()}: ${result.absence.id} (${result.absence.teacherName} on ${result.absence.date})`;
    });
    return;
  }

  if (action === "assign") {
    const absenceId = requiredStringOption(options, "absence-id");
    const subTeacherId = requiredStringOption(options, "sub-teacher-id");
    const periodsRaw = requiredStringOption(options, "periods");
    const periods = parsePeriods(periodsRaw);

    const updated = await apiRequest<AssignmentResponse>(
      ctx,
      `/api/absences/${absenceId}/assign`,
      {
        method: "POST",
        body: {
          subTeacherId,
          periods,
          notificationMethod: [],
        },
      }
    );

    printResult(ctx, updated, (absence) => {
      return `Assignment added. Absence ${absence.id} now has ${absence.assignments.length} assignment(s).`;
    });
    return;
  }

  throw new Error('Absences commands: "list", "create", "upsert", "assign"');
}
