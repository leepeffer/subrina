import type { ScheduleEntry } from "@/types";

/** Structured output from both AI and fallback parsers */
export interface ParsedSchedule {
  teacherName: string;
  gradeInfo: string;
  schedule: ScheduleEntry[];
  subjects: string[];
  parserUsed: "ai" | "fallback";
  confidence?: number;
  warnings?: string[];
}

/** JSON schema the AI must return */
export interface AIScheduleResponse {
  teacherName: string;
  gradeInfo: string;
  entries: Array<{
    period: number;
    day: string;
    className: string;
    room?: string | null;
  }>;
  subjects: string[];
  confidence: number;
  warnings: string[];
}

/** Provider abstraction */
export interface AIProvider {
  name: string;
  parseScheduleCSV(csvContent: string): Promise<AIScheduleResponse>;
}

/** Supported provider names */
export type AIProviderName = "anthropic" | "openai" | "gemini" | "openrouter";

/** Runtime configuration */
export interface AIConfig {
  provider: AIProviderName | null;
  apiKey: string;
  model?: string;
}
