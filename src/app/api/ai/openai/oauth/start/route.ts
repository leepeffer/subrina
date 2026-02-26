import { NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import { getOpenAIOAuthConfig } from "@/lib/ai/openai-oauth-config";
import { isDemoAIDisabled } from "@/lib/demo-mode";
import { featureDisabledResponse } from "@/lib/demo-responses";

const OAUTH_STATE_COOKIE = "openai_oauth_state";
const OAUTH_STATE_MAX_AGE_SECONDS = 60 * 10;

export async function GET(request: Request) {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  try {
    const config = getOpenAIOAuthConfig();
    const state = crypto.randomUUID();

    const authorizeUrl = new URL(config.authorizeUrl);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("client_id", config.clientId);
    authorizeUrl.searchParams.set("redirect_uri", config.redirectUri);
    authorizeUrl.searchParams.set("scope", config.scopes);
    authorizeUrl.searchParams.set("state", state);
    authorizeUrl.searchParams.set("prompt", "consent");

    const response = NextResponse.redirect(authorizeUrl);
    response.cookies.set(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: OAUTH_STATE_MAX_AGE_SECONDS,
      path: "/",
    });

    return response;
  } catch (error) {
    console.error("Failed to start OpenAI OAuth flow:", error);
    return NextResponse.redirect(
      new URL("/settings?openaiOAuth=not_configured", request.url)
    );
  }
}
