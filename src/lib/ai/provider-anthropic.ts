import type { AIProvider, AIScheduleResponse } from "./types";
import {
  buildScheduleParsingPrompt,
  SCHEDULE_PARSER_SYSTEM_MESSAGE,
} from "./prompt";

export function createAnthropicProvider(
  apiKey: string,
  model?: string
): AIProvider {
  return {
    name: "anthropic",
    async parseScheduleCSV(csvContent: string): Promise<AIScheduleResponse> {
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      const client = new Anthropic({ apiKey });

      const response = await client.messages.create({
        model: model ?? "claude-sonnet-4-20250514",
        max_tokens: 4096,
        system: SCHEDULE_PARSER_SYSTEM_MESSAGE,
        messages: [
          {
            role: "user",
            content: buildScheduleParsingPrompt(csvContent),
          },
        ],
      });

      const textBlock = response.content.find(
        (block) => block.type === "text"
      );
      if (!textBlock || textBlock.type !== "text") {
        throw new Error("No text response from Anthropic");
      }

      return JSON.parse(textBlock.text) as AIScheduleResponse;
    },
  };
}
