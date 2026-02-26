import type {
  AIProvider,
  AIScheduleResponse,
  ParsedSchedule,
} from "./types";
import type { ScheduleEntry, DayOfWeek, Period } from "@/types";
import { getAIConfig } from "./config";
import {
  inferCoverageRequirementFromClassName,
  inferSubjectFromClassName,
} from "@/lib/schedule";
import { z } from "zod";
import { getUserOpenAIAccessToken } from "./user-openai-auth";

// Zod schema for validating AI response structure
const aiResponseSchema = z.object({
  teacherName: z.string().min(1),
  gradeInfo: z.string(),
  entries: z.array(
    z.object({
      period: z.number().int().min(1).max(24),
      day: z.enum(["monday", "tuesday", "wednesday", "thursday", "friday"]),
      className: z.string().min(1),
      room: z.string().nullable().optional(),
    })
  ),
  subjects: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  warnings: z.array(z.string()),
});

/** Get the configured AI provider, or null if not configured */
async function getProvider(userId?: string): Promise<AIProvider | null> {
  if (userId) {
    try {
      const userOpenAIToken = await getUserOpenAIAccessToken(userId);
      if (userOpenAIToken) {
        const { createOpenAIProvider } = await import("./provider-openai");
        return createOpenAIProvider(userOpenAIToken, process.env.AI_MODEL);
      }
    } catch (error) {
      console.warn(
        "[AI Parser] Failed to load user OpenAI credentials, falling back to env config:",
        error
      );
    }
  }

  const config = getAIConfig();
  if (!config.provider) return null;

  switch (config.provider) {
    case "anthropic": {
      const { createAnthropicProvider } = await import("./provider-anthropic");
      return createAnthropicProvider(config.apiKey, config.model);
    }
    case "openai": {
      const { createOpenAIProvider } = await import("./provider-openai");
      return createOpenAIProvider(config.apiKey, config.model);
    }
    case "gemini": {
      const { createGeminiProvider } = await import("./provider-gemini");
      return createGeminiProvider(config.apiKey, config.model);
    }
    case "openrouter": {
      const { createOpenRouterProvider } = await import(
        "./provider-openrouter"
      );
      return createOpenRouterProvider(config.apiKey, config.model);
    }
    default:
      return null;
  }
}

/** Strip markdown code fences that some models wrap around JSON */
function cleanJsonResponse(text: string): string {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return match ? match[1].trim() : text.trim();
}

/** Transform validated AI response into ParsedSchedule */
function transformAIResponse(response: AIScheduleResponse): ParsedSchedule {
  const schedule: ScheduleEntry[] = response.entries.map((entry) => ({
    day: entry.day as DayOfWeek,
    period: entry.period as Period,
    className: entry.className,
    subject: inferSubjectFromClassName(entry.className),
    coverageRequirement: inferCoverageRequirementFromClassName(entry.className),
    ...(entry.room ? { room: entry.room } : {}),
  }));

  return {
    teacherName: response.teacherName,
    gradeInfo: response.gradeInfo,
    schedule,
    subjects: response.subjects,
    parserUsed: "ai",
    confidence: response.confidence,
    warnings: response.warnings,
  };
}

/**
 * Parse a single-teacher schedule CSV.
 * Tries AI first (if configured), falls back to regex parser.
 */
export async function parseScheduleCSV(
  csvContent: string,
  options?: {
    userId?: string;
  }
): Promise<ParsedSchedule> {
  // Attempt AI parsing first
  const provider = await getProvider(options?.userId);

  if (provider) {
    try {
      console.log(`[AI Parser] Using provider: ${provider.name}`);
      const rawResponse = await provider.parseScheduleCSV(csvContent);

      // Some models might return a string that needs JSON parsing
      const responseObj =
        typeof rawResponse === "string"
          ? JSON.parse(cleanJsonResponse(rawResponse))
          : rawResponse;

      // Validate the AI response structure with Zod
      const validated = aiResponseSchema.safeParse(responseObj);

      if (validated.success) {
        const result = transformAIResponse(validated.data);

        // Reject if confidence is too low
        if (result.confidence !== undefined && result.confidence < 0.5) {
          console.warn(
            `[AI Parser] ${provider.name} returned low confidence: ${result.confidence}. Falling back to regex.`
          );
        } else {
          console.log(
            `[AI Parser] ${provider.name} succeeded with confidence: ${result.confidence}`
          );
          return result;
        }
      } else {
        console.warn(
          `[AI Parser] ${provider.name} returned invalid structure:`,
          validated.error.flatten()
        );
      }
    } catch (error) {
      console.error(`[AI Parser] ${provider.name} failed:`, error);
    }
  } else {
    console.log("[AI Parser] No AI provider configured, using fallback.");
  }

  // Fallback to regex parser
  const { parseScheduleCSVFallback } = await import(
    "../schedule-csv-parser"
  );
  return parseScheduleCSVFallback(csvContent);
}
