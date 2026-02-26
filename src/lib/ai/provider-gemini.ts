import type { AIProvider, AIScheduleResponse } from "./types";
import {
  buildScheduleParsingPrompt,
  SCHEDULE_PARSER_SYSTEM_MESSAGE,
} from "./prompt";

export function createGeminiProvider(
  apiKey: string,
  model?: string
): AIProvider {
  return {
    name: "gemini",
    async parseScheduleCSV(csvContent: string): Promise<AIScheduleResponse> {
      const { GoogleGenerativeAI } = await import("@google/generative-ai");
      const genAI = new GoogleGenerativeAI(apiKey);

      const genModel = genAI.getGenerativeModel({
        model: model ?? "gemini-2.0-flash",
        systemInstruction: SCHEDULE_PARSER_SYSTEM_MESSAGE,
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0,
        },
      });

      const result = await genModel.generateContent(
        buildScheduleParsingPrompt(csvContent)
      );
      const response = result.response;
      const text = response.text();

      if (!text) {
        throw new Error("No response text from Gemini");
      }

      return JSON.parse(text) as AIScheduleResponse;
    },
  };
}
