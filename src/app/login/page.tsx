"use client";

import { useEffect, useState } from "react";
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  type AuthError,
  type Auth,
  type GoogleAuthProvider,
  type User,
} from "firebase/auth";
import { getFirebaseAuth, getGoogleProvider } from "@/lib/firebase-client";

export default function LoginPage() {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function getAuthClient():
    | { auth: Auth; provider: GoogleAuthProvider }
    | { error: string } {
    try {
      return {
        auth: getFirebaseAuth(),
        provider: getGoogleProvider(),
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Firebase auth is not configured.";
      return { error: message };
    }
  }

  async function createSessionForUser(user: User): Promise<boolean> {
    const idToken = await user.getIdToken();

    const res = await fetch("/api/auth/session", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });

    if (res.ok) return true;

    if (res.status === 403) {
      setError("Access denied. Your Google account is not on the allowlist.");
      return false;
    }

    let backendError = "";
    const contentType = res.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const data = (await res.json().catch(() => null)) as
        | { error?: string }
        | null;
      backendError = data?.error ?? "";
    } else {
      backendError = (await res.text().catch(() => "")) || "";
    }

    setError(
      backendError || "Sign-in failed due to a server error. Please try again."
    );
    return false;
  }

  useEffect(() => {
    let cancelled = false;

    async function completeRedirectSignIn() {
      setLoading(true);
      setError(null);

      try {
        const authClient = getAuthClient();
        if ("error" in authClient) {
          setError(authClient.error);
          return;
        }

        const result = await getRedirectResult(authClient.auth);
        if (!result?.user) return;

        const ok = await createSessionForUser(result.user);
        if (ok && !cancelled) {
          window.location.assign("/");
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "Sign-in failed";
        setError(message);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void completeRedirectSignIn();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSignIn() {
    setError(null);
    setLoading(true);

    try {
      const authClient = getAuthClient();
      if ("error" in authClient) {
        setError(authClient.error);
        return;
      }

      // Open Google sign-in popup
      const result = await signInWithPopup(authClient.auth, authClient.provider);
      const ok = await createSessionForUser(result.user);
      if (ok) {
        window.location.assign("/");
      }
    } catch (err: unknown) {
      const authError = err as Partial<AuthError>;
      const code = authError?.code ?? "";

      if (
        code === "auth/popup-closed-by-user" ||
        code === "auth/popup-blocked" ||
        code === "auth/cancelled-popup-request"
      ) {
        const authClient = getAuthClient();
        if ("error" in authClient) {
          setError(authClient.error);
          return;
        }

        await signInWithRedirect(authClient.auth, authClient.provider);
        return;
      }

      const message =
        err instanceof Error ? err.message : "Sign-in failed";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-sm mx-auto">
      <div className="bg-white rounded-2xl shadow-lg p-8 text-center">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Subrina</h1>
          <p className="text-sm text-gray-500 mt-1">
            Substitute Teacher Manager
          </p>
        </div>

        <div className="mb-6">
          <p className="text-sm text-gray-600">
            Sign in with an allowlisted Google account to continue.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200">
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        <button
          onClick={handleSignIn}
          disabled={loading}
          className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg border border-gray-300 bg-white text-gray-700 font-medium hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
          {loading ? "Signing in..." : "Sign in with Google"}
        </button>

        <p className="mt-6 text-xs text-gray-400">
          Access is restricted to allowlisted accounts.
        </p>
      </div>
    </div>
  );
}
