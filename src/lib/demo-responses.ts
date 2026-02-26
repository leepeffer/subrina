import { NextResponse } from "next/server";

export function readOnlyDemoResponse() {
  return NextResponse.json(
    {
      error: "Demo mode is read-only. Write operations are disabled.",
      code: "demo_read_only",
    },
    { status: 403 }
  );
}

export function featureDisabledResponse(
  feature: "ai" | "telegram" | "token_management"
) {
  const featureLabel =
    feature === "ai"
      ? "AI features"
      : feature === "telegram"
        ? "Telegram features"
        : "Token management";

  return NextResponse.json(
    {
      error: `${featureLabel} are disabled in this demo environment.`,
      code: "feature_disabled",
      feature,
    },
    { status: 403 }
  );
}
