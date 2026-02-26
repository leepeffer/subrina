import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase-admin";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import { getAuthConfigSummary, isEmailAllowed } from "@/lib/auth-config";

// 5 days in milliseconds
const SESSION_EXPIRY = 60 * 60 * 24 * 5 * 1000;

/**
 * POST — Create session cookie from Firebase ID token.
 * Body: { idToken: string }
 */
export async function POST(request: Request) {
  try {
    const { idToken } = await request.json();
    if (!idToken) {
      return NextResponse.json({ error: "Missing idToken" }, { status: 400 });
    }

    const auth = getAdminAuth();

    // Verify the ID token
    const decoded = await auth.verifyIdToken(idToken);
    if (!decoded.email) {
      return NextResponse.json({ error: "No email in token" }, { status: 400 });
    }

    // Check allow-list
    if (!isEmailAllowed(decoded.email)) {
      const authConfig = getAuthConfigSummary();
      const accessError = authConfig.allowAll
        ? "Access denied. Your email is not authorized."
        : authConfig.allowedDomainCount === 0 && authConfig.allowedEmailCount === 0
          ? "Access denied. No authorized email allowlist is configured on the server."
          : "Access denied. Your email is not authorized.";
      return NextResponse.json(
        { error: accessError },
        { status: 403 }
      );
    }

    // Create session cookie
    const sessionCookie = await auth.createSessionCookie(idToken, {
      expiresIn: SESSION_EXPIRY,
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        uid: decoded.uid,
        email: decoded.email,
        name: decoded.name || decoded.email.split("@")[0],
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: SESSION_EXPIRY / 1000, // maxAge is in seconds
      path: "/",
    });

    return response;
  } catch (err) {
    console.error("Session creation failed:", err);
    return NextResponse.json(
      { error: "Authentication failed" },
      { status: 401 }
    );
  }
}

/**
 * DELETE — Clear session cookie (logout).
 */
export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}
