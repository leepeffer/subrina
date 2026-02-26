import type { AIProvider, AIScheduleResponse } from "./types";
import {
  buildScheduleParsingPrompt,
  SCHEDULE_PARSER_SYSTEM_MESSAGE,
} from "./prompt";

export function createOpenRouterProvider(
  apiKey: string,
  model?: string
): AIProvider {
  return {
    name: "openrouter",
    async parseScheduleCSV(csvContent: string): Promise<AIScheduleResponse> {
      const { default: OpenAI } = await import("openai");
      const client = new OpenAI({
        apiKey,
        baseURL: "https://openrouter.ai/api/v1",
        defaultHeaders: {
          "HTTP-Referer":
            process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
          "X-Title": "Sub-Bot Schedule Parser",
        },
      });

      const response = await client.chat.completions.create({
        model: model ?? "anthropic/claude-sonnet-4",
        temperature: 0,
        messages: [
          { role: "system", content: SCHEDULE_PARSER_SYSTEM_MESSAGE },
          {
            role: "user",
            content: buildScheduleParsingPrompt(csvContent),
          },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error("No response content from OpenRouter");
      }

      return JSON.parse(content) as AIScheduleResponse;
    },
  };
}
