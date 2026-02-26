import type { AIConfig, AIProviderName } from "./types";

const VALID_PROVIDERS: AIProviderName[] = [
  "anthropic",
  "openai",
  "gemini",
  "openrouter",
];

export function getAIConfig(): AIConfig {
  const providerEnv = process.env.AI_PROVIDER?.toLowerCase().trim();

  if (
    !providerEnv ||
    !VALID_PROVIDERS.includes(providerEnv as AIProviderName)
  ) {
    return { provider: null, apiKey: "" };
  }

  const provider = providerEnv as AIProviderName;

  const keyMap: Record<AIProviderName, string> = {
    anthropic: process.env.ANTHROPIC_API_KEY ?? "",
    openai: process.env.OPENAI_API_KEY ?? "",
    gemini: process.env.GOOGLE_AI_API_KEY ?? "",
    openrouter: process.env.OPENROUTER_API_KEY ?? "",
  };

  const apiKey = keyMap[provider];
  if (!apiKey) {
    return { provider: null, apiKey: "" };
  }

  const model = process.env.AI_MODEL;

  return { provider, apiKey, model };
}
