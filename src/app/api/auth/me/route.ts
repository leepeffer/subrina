import { NextResponse } from "next/server";
import { verifyApiRequest } from "@/lib/api-auth";

export async function GET() {
  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  return NextResponse.json({
    uid: auth.user.uid,
    email: auth.user.email,
    name: auth.user.name,
    authMethod: auth.authMethod ?? "session",
    apiToken: auth.apiToken ?? null,
  });
}
