import { readFile } from "node:fs/promises";
import path from "node:path";

interface PromptFragments {
  identity: string;
  mission: string;
  skills: string[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;

let cache:
  | {
      expiresAt: number;
      value: PromptFragments;
    }
  | undefined;

const IDENTITY_PATH = "src/lib/telegram/agent/identity.md";
const MISSION_PATH = "src/lib/telegram/agent/mission.md";
const SKILL_PATHS = [
  "src/lib/telegram/agent/skills/absence-intake.md",
  "src/lib/telegram/agent/skills/availability-query.md",
  "src/lib/telegram/agent/skills/data-and-tools.md",
  "src/lib/telegram/agent/skills/safety-and-confirmation.md",
  "src/lib/telegram/agent/skills/cli-tool-usage.md",
];

async function readPromptFile(filePath: string): Promise<string> {
  const absolutePath = path.join(process.cwd(), filePath);
  const content = await readFile(absolutePath, "utf8");
  return content.trim();
}

function fallbackFragments(): PromptFragments {
  return {
    identity: "You are the Sub-Bot Telegram operations assistant.",
    mission:
      "Mission: convert natural-language school operations requests into safe, correct actions with minimal friction.",
    skills: [
      "Handle absence intake, availability questions, and safe confirmations.",
    ],
  };
}

export async function loadTelegramAgentPromptFragments(): Promise<PromptFragments> {
  const now = Date.now();
  if (cache && cache.expiresAt > now) {
    return cache.value;
  }

  try {
    const [identity, mission, ...skills] = await Promise.all([
      readPromptFile(IDENTITY_PATH),
      readPromptFile(MISSION_PATH),
      ...SKILL_PATHS.map((skillPath) => readPromptFile(skillPath)),
    ]);

    const value = { identity, mission, skills };
    cache = {
      expiresAt: now + CACHE_TTL_MS,
      value,
    };
    return value;
  } catch (error) {
    console.warn("[Telegram Agent Prompt Loader] Falling back:", error);
    const value = fallbackFragments();
    cache = {
      expiresAt: now + CACHE_TTL_MS,
      value,
    };
    return value;
  }
}
