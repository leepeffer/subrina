export function buildScheduleParsingPrompt(csvContent: string): string {
  return `You are parsing a teacher's weekly class schedule from a CSV file. The CSV represents ONE teacher's schedule in a grid format.

## CSV Content
\`\`\`
${csvContent}
\`\`\`

## Instructions

1. **Extract the teacher's name** from the header row (usually the first row). It typically follows the pattern "YYYY/YYYY - Teacher Name (Grade Info)" or similar. Extract just the name (e.g., "Joel Rast") and the grade/role info separately (e.g., "6thA Grade Homeroom").

2. **Identify the column headers** that represent days of the week (Monday through Friday). They may have trailing spaces or inconsistent formatting.

3. **For each numbered period row (periods 1-24)**, extract what class the teacher teaches on each day. The Time column contains the period's time range — ignore this as data but use it to confirm which row is which period.

4. **Skip non-period rows** like "Homeroom", "Recess", "Lunch", "Chapel", or duty assignments. These are not numbered period rows.

5. **Clean up class names**: Remove excessive whitespace. A typical class name looks like "Bible 6A HR6A" or "English 6B HR6B" where the last part may be a homeroom code. Keep the full string but normalize whitespace to single spaces.

6. **If a cell is empty**, the teacher has a free period — do NOT include an entry for it.

7. **Extract unique subject names** from the class entries. The subject is typically the first word(s) before the grade level (e.g., "Bible" from "Bible 6A HR6A", "English" from "English 6B HR6B", "US History" from "US History 11 HR6").

Return your response as a JSON object with this exact schema:
{
  "teacherName": "string - the teacher's full name",
  "gradeInfo": "string - grade/role info from the header, or empty string",
  "entries": [
    {
      "period": 1,
      "day": "monday",
      "className": "Bible 6A HR6A",
      "room": null
    }
  ],
  "subjects": ["Bible", "English"],
  "confidence": 0.95,
  "warnings": ["any issues noticed"]
}

Rules for the JSON:
- "period" must be an integer 1-24
- "day" must be one of: "monday", "tuesday", "wednesday", "thursday", "friday"
- "className" should have normalized whitespace (single spaces)
- "subjects" should be a deduplicated list
- "confidence" is your estimate (0.0 to 1.0) of how accurately you parsed the data
- "warnings" lists any ambiguities or issues encountered (empty array if none)
- Return ONLY the JSON object, no markdown fences, no explanation text`;
}

export const SCHEDULE_PARSER_SYSTEM_MESSAGE =
  "You are a precise data extraction tool. You parse CSV schedule data and return structured JSON. You never add explanatory text outside the JSON. You are meticulous about matching period numbers to the correct day columns.";
