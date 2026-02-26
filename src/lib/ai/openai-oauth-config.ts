export interface OpenAIOAuthConfig {
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string;
}

const DEFAULT_AUTHORIZE_URL = "https://auth.openai.com/oauth/authorize";
const DEFAULT_TOKEN_URL = "https://auth.openai.com/oauth/token";
const DEFAULT_SCOPES = "openid profile email offline_access";

export function getOpenAIOAuthConfig(): OpenAIOAuthConfig {
  const clientId = process.env.OPENAI_OAUTH_CLIENT_ID?.trim();
  const redirectUri = process.env.OPENAI_OAUTH_REDIRECT_URI?.trim();

  if (!clientId || !redirectUri) {
    throw new Error(
      "OpenAI OAuth is not configured. Set OPENAI_OAUTH_CLIENT_ID and OPENAI_OAUTH_REDIRECT_URI."
    );
  }

  return {
    clientId,
    clientSecret: process.env.OPENAI_OAUTH_CLIENT_SECRET?.trim() || undefined,
    redirectUri,
    authorizeUrl:
      process.env.OPENAI_OAUTH_AUTHORIZE_URL?.trim() || DEFAULT_AUTHORIZE_URL,
    tokenUrl: process.env.OPENAI_OAUTH_TOKEN_URL?.trim() || DEFAULT_TOKEN_URL,
    scopes: process.env.OPENAI_OAUTH_SCOPES?.trim() || DEFAULT_SCOPES,
  };
}
