import { cookies } from "next/headers";
import { getAdminAuth } from "@/lib/firebase-admin";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import { isEmailAllowed } from "@/lib/auth-config";

export interface SessionUser {
  uid: string;
  email: string;
  name: string;
}

/**
 * Reads the session cookie and verifies it with Firebase Admin.
 * Returns the user if valid + allowed, or null.
 * Use in server component pages.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!sessionCookie) return null;

    const auth = getAdminAuth();
    const decoded = await auth.verifySessionCookie(sessionCookie, true);

    if (!decoded.email || !isEmailAllowed(decoded.email)) return null;

    return {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name || decoded.email.split("@")[0],
    };
  } catch {
    return null;
  }
}
