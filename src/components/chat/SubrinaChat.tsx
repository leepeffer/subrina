"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type {
  ChatMessage,
  ChatThreadState,
  ChatTurnRequest,
  ChatUiAction,
} from "@/lib/subrina/chat-types";

interface SubrinaChatSettings {
  enabled: boolean;
  retentionDays: number;
  streamingMode: "hybrid";
}

interface ThreadResponse {
  settings: SubrinaChatSettings;
  thread: ChatThreadState;
  messages: ChatMessage[];
}

interface AssistantFinalEvent {
  thread: ChatThreadState;
  assistantMessage: ChatMessage;
}

function parseSseBlock(
  block: string
): { event: string; data: unknown } | null {
  const lines = block.split("\n").map((line) => line.trim());
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim() || "message";
      continue;
    }
    if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).trim());
    }
  }

  if (dataLines.length === 0) return null;
  const raw = dataLines.join("\n");
  try {
    return { event: eventName, data: JSON.parse(raw) };
  } catch {
    return null;
  }
}

function actionKey(action: ChatUiAction, index: number): string {
  return `${action.type}:${action.value ?? ""}:${index}`;
}

function actionLabelForUser(action: ChatUiAction): string {
  if (action.type === "confirm_absence") return "Confirm";
  if (action.type === "cancel_pending") return "Cancel";
  if (action.type === "skip_assignment") return "Skip assignment";
  return action.label;
}

export default function SubrinaChat() {
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [settings, setSettings] = useState<SubrinaChatSettings | null>(null);
  const [, setThread] = useState<ChatThreadState | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [streamingContent, setStreamingContent] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const chatEnabled = settings?.enabled ?? false;

  async function loadThread() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/chat/subrina/thread");
      const payload = (await response.json().catch(() => ({}))) as ThreadResponse & {
        error?: string;
      };
      if (!response.ok) {
        setError(payload.error || "Failed to load chat thread.");
        return;
      }
      setSettings(payload.settings);
      setThread(payload.thread);
      setMessages(payload.messages ?? []);
    } catch {
      setError("Failed to load chat thread.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadThread();
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [messages, streamingContent]);

  async function sendTurn(turn: ChatTurnRequest, optimisticContent?: string) {
    if (sending) return;

    setSending(true);
    setError(null);

    if (optimisticContent?.trim()) {
      const optimisticMessage: ChatMessage = {
        id: `local-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        role: "user",
        content: optimisticContent,
        kind: "text",
        actions: [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticMessage]);
    }

    try {
      const response = await fetch("/api/chat/subrina/turn/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(turn),
      });

      if (!response.ok || !response.body) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error || "Failed to send chat turn.");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          const parsed = parseSseBlock(block);
          if (!parsed) continue;

          if (parsed.event === "assistant_token") {
            const payload = parsed.data as { token?: string };
            if (payload.token) {
              setStreamingContent((prev) => `${prev}${payload.token}`);
            }
            continue;
          }

          if (parsed.event === "assistant_final") {
            const payload = parsed.data as AssistantFinalEvent;
            setThread(payload.thread);
            setMessages((prev) => [...prev, payload.assistantMessage]);
            setStreamingContent("");
            continue;
          }

          if (parsed.event === "error") {
            const payload = parsed.data as { message?: string };
            setError(payload.message || "Chat stream failed.");
            setStreamingContent("");
            continue;
          }
        }
      }

      if (buffer.trim()) {
        const parsed = parseSseBlock(buffer);
        if (parsed?.event === "assistant_final") {
          const payload = parsed.data as AssistantFinalEvent;
          setThread(payload.thread);
          setMessages((prev) => [...prev, payload.assistantMessage]);
          setStreamingContent("");
        } else if (parsed?.event === "error") {
          const payload = parsed.data as { message?: string };
          setError(payload.message || "Chat stream failed.");
          setStreamingContent("");
        }
      }
    } catch {
      setError("Failed to send chat turn.");
      setStreamingContent("");
    } finally {
      setSending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitCurrentInput();
  }

  async function submitCurrentInput() {
    const text = input.trim();
    if (!text || sending || !chatEnabled) return;

    setInput("");
    await sendTurn(
      {
        kind: "message",
        text,
      },
      text
    );
  }

  async function handleAction(action: ChatUiAction) {
    if (sending || !chatEnabled) return;
    await sendTurn(
      {
        kind: "action",
        action: {
          type: action.type,
          ...(action.value ? { value: action.value } : {}),
        },
      },
      `[Action] ${actionLabelForUser(action)}`
    );
  }

  async function handleClearChat() {
    if (sending) return;
    const confirmed = window.confirm(
      "Clear this chat history? This will remove the current thread."
    );
    if (!confirmed) return;

    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/chat/subrina/thread", {
        method: "DELETE",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error || "Failed to clear chat.");
        return;
      }
      setMessages([]);
      setStreamingContent("");
      await loadThread();
    } catch {
      setError("Failed to clear chat.");
    } finally {
      setSending(false);
    }
  }

  const renderedMessages = useMemo(() => messages, [messages]);

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-6 text-sm text-gray-600">
        Loading Subrina chat...
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 h-[75vh] flex flex-col">
      <div className="px-4 py-3 border-b border-gray-200 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Subrina Chat</h2>
          <p className="text-xs text-gray-500">
            {chatEnabled
              ? `History retained for ${settings?.retentionDays ?? 30} days`
              : "Chat is disabled in settings"}
          </p>
        </div>
        <button
          type="button"
          onClick={handleClearChat}
          disabled={sending}
          className="px-3 py-1.5 text-xs font-medium rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          Clear Chat
        </button>
      </div>

      {error && (
        <div className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-auto p-4 space-y-3">
        {renderedMessages.length === 0 && !streamingContent && (
          <div className="text-sm text-gray-500">
            Ask Subrina to report absences, check coverage availability, or answer
            general questions.
          </div>
        )}

        {renderedMessages.map((message) => (
          <div
            key={message.id}
            className={`max-w-[85%] rounded-lg px-3 py-2 ${
              message.role === "user"
                ? "ml-auto bg-blue-600 text-white"
                : message.kind === "error"
                  ? "bg-red-50 border border-red-200 text-red-800"
                  : "bg-gray-100 text-gray-900"
            }`}
          >
            <div className="whitespace-pre-wrap text-sm">{message.content}</div>
            {message.actions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {message.actions.map((action, index) => (
                  <button
                    key={actionKey(action, index)}
                    type="button"
                    disabled={sending || !chatEnabled}
                    onClick={() => handleAction(action)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
                      action.style === "primary"
                        ? "bg-blue-600 text-white border-blue-600"
                        : action.style === "danger"
                          ? "bg-red-600 text-white border-red-600"
                          : "bg-white text-gray-700 border-gray-300"
                    } disabled:opacity-50`}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {streamingContent && (
          <div className="max-w-[85%] rounded-lg px-3 py-2 bg-gray-100 text-gray-900">
            <div className="whitespace-pre-wrap text-sm">{streamingContent}</div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-gray-200 p-3 space-y-2">
        {!chatEnabled && (
          <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            Subrina chat is currently disabled.
          </div>
        )}
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Type a message to Subrina..."
          className="w-full min-h-[76px] max-h-52 resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          disabled={sending || !chatEnabled}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (!sending) {
                void submitCurrentInput();
              }
            }
          }}
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending || !chatEnabled || !input.trim()}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {sending ? "Sending..." : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
