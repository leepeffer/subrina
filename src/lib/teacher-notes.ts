const IMPORT_NOTE_START = "[[WEEKLY_AVAILABILITY_IMPORT]]";
const IMPORT_NOTE_END = "[[/WEEKLY_AVAILABILITY_IMPORT]]";

function fileNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function prettifyImportLine(line: string): string | null {
  if (!line) return null;
  if (line.toLowerCase().startsWith("imported from weekly availability json")) {
    return "Imported Schedule (JSON)";
  }
  if (line.toLowerCase().startsWith("imported schedule")) {
    return "Imported Schedule (JSON)";
  }
  if (line.startsWith("School Year:")) {
    return `Year:${line.slice("School Year:".length)}`;
  }
  if (line.startsWith("Grade Info:")) {
    return `Grade/Homeroom:${line.slice("Grade Info:".length)}`;
  }
  if (line.startsWith("Source File:")) {
    return `Source: ${fileNameFromPath(line.slice("Source File:".length).trim())}`;
  }
  if (line.startsWith("Source:")) {
    return `Source: ${fileNameFromPath(line.slice("Source:".length).trim())}`;
  }
  return line;
}

export function cleanTeacherNotesForDisplay(notes: string): string {
  if (!notes.trim()) return "";

  const escapedStart = IMPORT_NOTE_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = IMPORT_NOTE_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blockRegex = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`, "g");

  const cleaned = notes.replace(blockRegex, (block) => {
    const inner = block
      .replace(IMPORT_NOTE_START, "")
      .replace(IMPORT_NOTE_END, "")
      .trim();

    const lines = inner
      .split("\n")
      .map((line) => prettifyImportLine(line.trim()))
      .filter((line): line is string => Boolean(line));

    return lines.join("\n");
  });

  return cleaned.replace(/\n{3,}/g, "\n\n").trim();
}
