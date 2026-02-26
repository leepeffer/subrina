interface AuthConfig {
  allowAll: boolean;
  allowedDomains: Set<string>;
  allowedEmails: Set<string>;
}

function parseBoolean(value: string | undefined, fallback = false): boolean {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function parseCsvSet(value: string | undefined): Set<string> {
  if (!value) return new Set<string>();
  return new Set(
    value
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

function loadAuthConfig(): AuthConfig {
  return {
    allowAll: parseBoolean(process.env.AUTH_ALLOW_ALL, false),
    allowedDomains: parseCsvSet(process.env.AUTH_ALLOWED_DOMAINS),
    allowedEmails: parseCsvSet(process.env.AUTH_ALLOWED_EMAILS),
  };
}

export function isEmailAllowed(email: string): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return false;

  const config = loadAuthConfig();
  if (config.allowAll) return true;

  if (config.allowedEmails.has(normalizedEmail)) return true;

  const atIndex = normalizedEmail.lastIndexOf("@");
  if (atIndex === -1) return false;
  const domain = normalizedEmail.slice(atIndex + 1);
  return config.allowedDomains.has(domain);
}

export function getAuthConfigSummary(): {
  allowAll: boolean;
  allowedDomainCount: number;
  allowedEmailCount: number;
} {
  const config = loadAuthConfig();
  return {
    allowAll: config.allowAll,
    allowedDomainCount: config.allowedDomains.size,
    allowedEmailCount: config.allowedEmails.size,
  };
}
