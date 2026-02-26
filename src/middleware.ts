import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import {
  isDemoAIDisabled,
  isDemoReadOnlyMode,
  isDemoTelegramDisabled,
  isDemoTokenManagementDisabled,
  isMutatingMethod,
} from "@/lib/demo-mode";
import {
  featureDisabledResponse,
  readOnlyDemoResponse,
} from "@/lib/demo-responses";

/**
 * Edge Runtime middleware — checks for session cookie existence.
 * Does NOT verify cryptographically (can't run firebase-admin in Edge).
 * Full verification happens in each page/route via getSessionUser() / verifyApiRequest().
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApiPath = pathname.startsWith("/api/");
  const isAuthSessionPath = pathname.startsWith("/api/auth/session");
  const isTelegramWebhookPath = pathname.startsWith("/api/telegram/webhook");
  const isReadOnlySafeApiCall =
    request.method.toUpperCase() === "POST" &&
    (pathname === "/api/availability" ||
      pathname === "/api/matching" ||
      pathname === "/api/matching/by-period");

  // Public paths — no auth required
  if (
    pathname === "/login" ||
    isAuthSessionPath ||
    isTelegramWebhookPath
  ) {
    return NextResponse.next();
  }

  if (isApiPath) {
    if (isDemoTelegramDisabled() && pathname.startsWith("/api/telegram/")) {
      return featureDisabledResponse("telegram");
    }

    if (isDemoAIDisabled()) {
      if (pathname.startsWith("/api/ai/")) {
        return featureDisabledResponse("ai");
      }
      if (pathname.startsWith("/api/chat/subrina/")) {
        return featureDisabledResponse("ai");
      }
    }

    if (
      isDemoTokenManagementDisabled() &&
      pathname.startsWith("/api/auth/tokens")
    ) {
      return featureDisabledResponse("token_management");
    }

    if (
      isDemoReadOnlyMode() &&
      isMutatingMethod(request.method) &&
      !isReadOnlySafeApiCall &&
      !isAuthSessionPath
    ) {
      return readOnlyDemoResponse();
    }
  }

  const session = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authHeader = request.headers.get("authorization") ?? "";
  const hasBearer = /^Bearer\s+\S+$/i.test(authHeader);

  if (isApiPath) {
    if (!session && !hasBearer) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, sitemap.xml, robots.txt
     * - Public assets
     */
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
