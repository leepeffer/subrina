import { NextRequest, NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";
import {
  exchangeOpenAIOAuthCode,
  setUserOpenAIOAuthTokens,
} from "@/lib/ai/user-openai-auth";
import { isDemoAIDisabled } from "@/lib/demo-mode";

const OAUTH_STATE_COOKIE = "openai_oauth_state";

function redirectToSettings(
  request: NextRequest,
  status: string
): NextResponse {
  const url = new URL("/settings", request.url);
  url.searchParams.set("openaiOAuth", status);

  const response = NextResponse.redirect(url);
  response.cookies.set(OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}

export async function GET(request: NextRequest) {
  if (isDemoAIDisabled()) {
    return redirectToSettings(request, "disabled");
  }

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) {
    return redirectToSettings(request, "unauthorized");
  }

  const stateFromCookie = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");

  if (oauthError) {
    return redirectToSettings(request, "denied");
  }

  if (!code || !state || !stateFromCookie || state !== stateFromCookie) {
    return redirectToSettings(request, "invalid_state");
  }

  try {
    const tokens = await exchangeOpenAIOAuthCode(code);
    await setUserOpenAIOAuthTokens(auth.user.uid, tokens);
    return redirectToSettings(request, "connected");
  } catch (error) {
    console.error("OpenAI OAuth callback failed:", error);
    return redirectToSettings(request, "failed");
  }
}
