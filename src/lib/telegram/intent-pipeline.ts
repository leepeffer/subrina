import type { ParsedAbsenceIntentV2, ParsedTelegramIntent } from "./types";

export function isCompleteAbsenceIntent(intent: ParsedAbsenceIntentV2): boolean {
  return Boolean(
    intent.intentType === "report_absence" &&
      intent.teacherQuery &&
      intent.occurrences.length > 0 &&
      intent.occurrences.every((occurrence) => occurrence.periods.length > 0)
  );
}

export function isCompleteAvailabilityIntent(
  intent: ParsedTelegramIntent
): boolean {
  return Boolean(
    intent.intentType === "availability_query" &&
      intent.availabilitySlots &&
      intent.availabilitySlots.length > 0 &&
      intent.availabilitySlots.every((slot) => slot.periods.length > 0)
  );
}

export function isCompleteGeneralQnAIntent(
  intent: ParsedTelegramIntent
): boolean {
  return Boolean(intent.intentType === "general_qna" && intent.qnaQuestion?.trim());
}

export function isAcceptableAIIntent(
  intent: ParsedTelegramIntent,
  minConfidence: number
): boolean {
  if (intent.intentType === "report_absence") {
    return intent.confidence >= minConfidence && isCompleteAbsenceIntent(intent);
  }
  if (intent.intentType === "availability_query") {
    return (
      intent.confidence >= minConfidence &&
      isCompleteAvailabilityIntent(intent)
    );
  }
  if (intent.intentType === "general_qna") {
    return (
      intent.confidence >= Math.min(minConfidence, 0.4) &&
      isCompleteGeneralQnAIntent(intent)
    );
  }
  return false;
}

interface ResolveIntentOptions {
  minConfidence: number;
  parseAI: () => Promise<ParsedTelegramIntent | null>;
  parseRegex: () => ParsedTelegramIntent | null;
  onLog?: (message: string) => void;
}

export async function resolveTelegramIntentWithFallback(
  options: ResolveIntentOptions
): Promise<ParsedTelegramIntent | null> {
  const aiIntent = await options.parseAI();

  if (aiIntent && isAcceptableAIIntent(aiIntent, options.minConfidence)) {
    options.onLog?.(
      `[Telegram Intent] Using AI parser with confidence ${aiIntent.confidence}`
    );
    return aiIntent;
  }

  if (aiIntent) {
    options.onLog?.(
      `[Telegram Intent] AI parser not accepted (confidence=${aiIntent.confidence}, missing=${aiIntent.missingFields.join(",")}). Falling back to regex.`
    );

    if (aiIntent.intentType === "general_qna" && isCompleteGeneralQnAIntent(aiIntent)) {
      options.onLog?.(
        "[Telegram Intent] Keeping AI general_qna intent despite low confidence."
      );
      return aiIntent;
    }
  }

  const regexIntent = options.parseRegex();
  if (regexIntent) {
    options.onLog?.("[Telegram Intent] Using regex parser fallback.");
    return regexIntent;
  }

  return aiIntent ?? null;
}

export async function resolveAbsenceIntentWithFallback(
  options: ResolveIntentOptions
): Promise<ParsedAbsenceIntentV2 | null> {
  return resolveTelegramIntentWithFallback(options);
}
