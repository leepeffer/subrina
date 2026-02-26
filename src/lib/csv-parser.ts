import Papa from "papaparse";

export interface ParsedCSV {
  headers: string[];
  rows: Record<string, string>[];
  errors: Papa.ParseError[];
}

export function parseCSVContent(content: string): ParsedCSV {
  const result = Papa.parse(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header: string) => header.trim(),
  });
  return {
    headers: result.meta.fields ?? [],
    rows: result.data as Record<string, string>[],
    errors: result.errors,
  };
}

export interface ColumnMapping {
  name: string | null;
  email: string | null;
  phone: string | null;
  subjects: string | null;
  isTA: string | null;
  // For grid format: map CSV column headers to day+period
  scheduleColumns: Record<string, { day: string; period: number }>;
}
