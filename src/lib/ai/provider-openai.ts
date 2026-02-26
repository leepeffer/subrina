import type { AIProvider, AIScheduleResponse } from "./types";
import {
  buildScheduleParsingPrompt,
  SCHEDULE_PARSER_SYSTEM_MESSAGE,
} from "./prompt";

export function createOpenAIProvider(
  apiKey: string,
  model?: string
): AIProvider {
  return {
    name: "openai",
    async parseScheduleCSV(csvContent: string): Promise<AIScheduleResponse> {
      const { default: OpenAI } = await import("openai");
      const client = new OpenAI({ apiKey });

      const response = await client.chat.completions.create({
        model: model ?? "gpt-4o",
        temperature: 0,
        response_format: { type: "json_object" },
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
        throw new Error("No response content from OpenAI");
      }

      return JSON.parse(content) as AIScheduleResponse;
    },
  };
}
