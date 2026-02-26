import { apiRequest, printResult, type CliContext } from "../http";

interface WhoAmI {
  uid: string;
  email: string;
  name: string;
  authMethod: "session" | "api_token";
  apiToken: {
    id: string;
    label: string;
    scope: string;
  } | null;
}

export async function runAuthCommand(
  ctx: CliContext,
  action: string | undefined
) {
  if (action !== "whoami") {
    throw new Error('Auth command supports only: "whoami"');
  }

  const me = await apiRequest<WhoAmI>(ctx, "/api/auth/me");
  printResult(ctx, me, (value) => {
    const tokenLabel = value.apiToken?.label
      ? ` (token: ${value.apiToken.label})`
      : "";
    return `${value.name} <${value.email}> via ${value.authMethod}${tokenLabel}`;
  });
}
