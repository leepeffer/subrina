export interface CliContext {
  baseUrl: string;
  token: string;
  asJson: boolean;
}

interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  query?: Record<string, string | undefined>;
  body?: unknown;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export function createCliContext(params: {
  baseUrl: string;
  token: string;
  asJson: boolean;
}): CliContext {
  return {
    baseUrl: normalizeBaseUrl(params.baseUrl),
    token: params.token.trim(),
    asJson: params.asJson,
  };
}

function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | undefined>
): string {
  const url = new URL(path, `${baseUrl}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (typeof value === "string" && value.length > 0) {
        url.searchParams.set(key, value);
      }
    }
  }
  return url.toString();
}

function prettyError(details: unknown): string {
  if (!details) return "Unknown error";
  if (typeof details === "string") return details;
  if (typeof details === "object" && "error" in details) {
    const value = (details as { error?: unknown }).error;
    if (typeof value === "string") return value;
  }
  return JSON.stringify(details);
}

export async function apiRequest<T>(
  ctx: CliContext,
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const method = options.method ?? "GET";
  const url = buildUrl(ctx.baseUrl, path, options.query);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${ctx.token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    throw new Error(
      `[${response.status}] ${method} ${path}: ${prettyError(payload)}`
    );
  }

  return payload as T;
}

export function printResult<T>(
  ctx: CliContext,
  data: T,
  render: (value: T) => string
): void {
  if (ctx.asJson) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  console.log(render(data));
}
