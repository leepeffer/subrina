import { apiRequest, printResult, type CliContext } from "../http";

interface TeacherListItem {
  id: string;
  name: string;
  email: string;
  phone: string;
  teacherType: string;
  subjects: string[];
}

export async function runTeachersCommand(
  ctx: CliContext,
  action: string | undefined,
  options: Record<string, string | boolean>
) {
  if (action !== "list") {
    throw new Error('Teachers command supports only: "list"');
  }

  const search = typeof options.search === "string" ? options.search : undefined;
  const subject = typeof options.subject === "string" ? options.subject : undefined;

  const teachers = await apiRequest<TeacherListItem[]>(ctx, "/api/teachers", {
    query: { search, subject },
  });

  printResult(ctx, teachers, (rows) => {
    if (rows.length === 0) return "No teachers found.";
    return rows
      .map(
        (teacher) =>
          `${teacher.id} | ${teacher.name} | ${teacher.teacherType} | cannot-sub: ${
            teacher.subjects.join(", ") || "none"
          }`
      )
      .join("\n");
  });
}
