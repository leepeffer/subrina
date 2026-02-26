import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config({ path: ".env.local" });
dotenv.config();

function getModel(): string {
  const configured =
    process.env.OPENROUTER_TEST_MODEL?.trim() ||
    process.env.TELEGRAM_INTENT_AI_MODEL?.trim() ||
    process.env.AI_MODEL?.trim();
  return configured || "x-ai/grok-4.1-fast";
}

function getQuestionFromArgs(): string {
  const fromArgs = process.argv.slice(2).join(" ").trim();
  if (fromArgs) return fromArgs;
  return "What is 7 + 5? Reply with only the number.";
}

async function main() {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "Missing OPENROUTER_API_KEY. Add it to .env.local or export it in your shell."
    );
  }

  const model = getModel();
  const question = getQuestionFromArgs();

  const client = new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer":
        process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000",
      "X-Title": "Sub-Bot OpenRouter Smoke Test",
    },
  });

  const startedAt = Date.now();
  const response = await client.chat.completions.create({
    model,
    temperature: 0,
    messages: [
      {
        role: "system",
        content: "You are a concise assistant for smoke tests.",
      },
      {
        role: "user",
        content: question,
      },
    ],
  });
  const elapsedMs = Date.now() - startedAt;

  const answer = response.choices[0]?.message?.content?.trim() ?? "";
  if (!answer) {
    throw new Error("OpenRouter returned an empty response.");
  }

  console.log("[openrouter-smoke] PASS");
  console.log(`[openrouter-smoke] model: ${model}`);
  console.log(`[openrouter-smoke] question: ${question}`);
  console.log(`[openrouter-smoke] answer: ${answer}`);
  console.log(`[openrouter-smoke] latency_ms: ${elapsedMs}`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[openrouter-smoke] FAIL: ${message}`);
  process.exit(1);
});
