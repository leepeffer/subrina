function parseBoolean(value: string | undefined, fallback = false): boolean {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isMutatingMethod(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

export function isDemoReadOnlyMode(): boolean {
  return parseBoolean(process.env.DEMO_READ_ONLY, false);
}

export function isDemoAIDisabled(): boolean {
  return parseBoolean(process.env.DEMO_DISABLE_AI, false);
}

export function isDemoTelegramDisabled(): boolean {
  return parseBoolean(process.env.DEMO_DISABLE_TELEGRAM, false);
}

export function isDemoTokenManagementDisabled(): boolean {
  return parseBoolean(process.env.DEMO_DISABLE_TOKEN_MANAGEMENT, false);
}

export function getAppModeFlags() {
  return {
    demoReadOnly: isDemoReadOnlyMode(),
    disableAI: isDemoAIDisabled(),
    disableTelegram: isDemoTelegramDisabled(),
    disableTokenManagement: isDemoTokenManagementDisabled(),
  };
}
