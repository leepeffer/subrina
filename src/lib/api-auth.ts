import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase-admin";
import { authenticateApiToken, type ApiTokenScope } from "@/lib/api-tokens";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import { isEmailAllowed } from "@/lib/auth-config";

interface AuthResult {
  authorized: boolean;
  response: NextResponse;
  authMethod?: "session" | "api_token";
  user?: {
    uid: string;
    email: string;
    name: string;
  };
  apiToken?: {
    id: string;
    label: string;
    scope: ApiTokenScope;
  };
}

/**
 * Verifies the session cookie for API route handlers.
 * Usage:
 *   const auth = await verifyApiRequest();
 *   if (!auth.authorized) return auth.response;
 */
export async function verifyApiRequest(): Promise<AuthResult> {
  try {
    const headerStore = await headers();
    const authHeader = headerStore.get("authorization");
    const bearerToken = authHeader?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();

    if (bearerToken) {
      const tokenAuth = await authenticateApiToken(bearerToken);
      if (!tokenAuth) {
        return {
          authorized: false,
          response: NextResponse.json({ error: "Invalid API token" }, { status: 401 }),
        };
      }

      const adminAuth = getAdminAuth();
      const userRecord = await adminAuth.getUser(tokenAuth.userId);
      const email = userRecord.email ?? "";
      if (!email || !isEmailAllowed(email)) {
        return {
          authorized: false,
          response: NextResponse.json({ error: "Access denied" }, { status: 403 }),
        };
      }

      return {
        authorized: true,
        authMethod: "api_token",
        response: NextResponse.json({ ok: true }),
        user: {
          uid: userRecord.uid,
          email,
          name: userRecord.displayName || email.split("@")[0],
        },
        apiToken: {
          id: tokenAuth.tokenId,
          label: tokenAuth.label,
          scope: tokenAuth.scope,
        },
      };
    }

    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;

    if (!sessionCookie) {
      return {
        authorized: false,
        response: NextResponse.json({ error: "Not authenticated" }, { status: 401 }),
      };
    }

    const auth = getAdminAuth();
    const decoded = await auth.verifySessionCookie(sessionCookie, true);

    if (!decoded.email || !isEmailAllowed(decoded.email)) {
      return {
        authorized: false,
        response: NextResponse.json({ error: "Access denied" }, { status: 403 }),
      };
    }

    return {
      authorized: true,
      authMethod: "session",
      response: NextResponse.json({ ok: true }), // not used when authorized
      user: {
        uid: decoded.uid,
        email: decoded.email,
        name: decoded.name || decoded.email.split("@")[0],
      },
    };
  } catch {
    return {
      authorized: false,
      response: NextResponse.json({ error: "Invalid authentication" }, { status: 401 }),
    };
  }
}
