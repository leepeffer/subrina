import { verifyApiRequest } from "@/lib/api-auth";
import { getSubrinaChatSettings } from "@/lib/subrina/chat-config";
import { processSubrinaChatTurn } from "@/lib/subrina/chat-engine";
import { chatTurnRequestSchema } from "@/lib/validation";
import {
  isDemoAIDisabled,
  isDemoReadOnlyMode,
} from "@/lib/demo-mode";
import { featureDisabledResponse, readOnlyDemoResponse } from "@/lib/demo-responses";

export const runtime = "nodejs";

function buildSseEvent(eventName: string, payload: unknown): string {
  return `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

export async function POST(request: Request) {
  if (isDemoAIDisabled()) return featureDisabledResponse("ai");
  if (isDemoReadOnlyMode()) return readOnlyDemoResponse();

  const auth = await verifyApiRequest();
  if (!auth.authorized || !auth.user) return auth.response;

  const rawBody = (await request.json().catch(() => ({}))) as unknown;
  const parsed = chatTurnRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({
        error: "Validation failed",
        details: parsed.error.flatten(),
      }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const settings = await getSubrinaChatSettings();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const emit = (eventName: string, payload: unknown) => {
        controller.enqueue(encoder.encode(buildSseEvent(eventName, payload)));
      };

      const run = async () => {
        emit("meta", {
          turnKind: parsed.data.kind,
          streamingMode: settings.streamingMode,
        });

        if (!settings.enabled) {
          emit("error", {
            message:
              "Subrina chat is currently disabled. Enable it in Settings to continue.",
          });
          return;
        }

        try {
          const result = await processSubrinaChatTurn({
            userId: auth.user!.uid,
            retentionDays: settings.retentionDays,
            turn: parsed.data,
            onQnaToken: (token) => {
              emit("assistant_token", { token });
            },
          });

          emit("assistant_final", result);
        } catch (error) {
          emit("error", {
            message:
              error instanceof Error
                ? error.message
                : "Failed to process chat turn.",
          });
        }
      };

      run()
        .catch((error) => {
          emit("error", {
            message:
              error instanceof Error ? error.message : "Unexpected stream error.",
          });
        })
        .finally(() => {
          controller.close();
        });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
