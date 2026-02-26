"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { SemesterConfig, TeacherType } from "@/types";
import AppShell from "@/components/layout/AppShell";
import { useAppMode } from "@/components/layout/AppModeProvider";

interface OpenAICredentialsStatus {
  connected: boolean;
  mode: "api_key" | "oauth" | null;
  hasApiKey: boolean;
  hasRefreshToken: boolean;
  expiresAt: string | null;
  connectedAt: string | null;
  updatedAt: string | null;
  oauthConfigured: boolean;
}

interface ApiTokenSummary {
  id: string;
  label: string;
  scope: "full_access";
  status: "active" | "revoked";
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

interface TelegramWebhookStatus {
  url?: string;
  pendingUpdateCount?: number;
  lastErrorDate?: number;
  lastErrorMessage?: string;
  hasCustomCertificate?: boolean;
  expectedWebhookUrl?: string;
}

interface TelegramIntentSettings {
  enabled: boolean;
  generalAgentEnabled: boolean;
  provider: "openrouter" | "openai" | "anthropic" | null;
  model: string;
  reasoningLevel: "off" | "low" | "medium" | "high";
  minConfidence: number;
  timeoutMs: number;
  maxOccurrences: number;
  updatedAt?: string;
  updatedBy?: string;
}

interface SubrinaChatSettings {
  enabled: boolean;
  retentionDays: number;
  streamingMode: "hybrid";
  updatedAt?: string;
  updatedBy?: string;
}

interface SubjectCatalogSettings {
  subjects: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export default function SettingsPage() {
  const router = useRouter();
  const appMode = useAppMode();
  const isReadOnlyDemo = appMode.demoReadOnly;
  const isAIDisabled = appMode.disableAI;
  const isTelegramDisabled = appMode.disableTelegram;
  const isTokenManagementDisabled = appMode.disableTokenManagement;
  const [semester, setSemester] = useState<SemesterConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [newHoliday, setNewHoliday] = useState("");
  const [openAIStatus, setOpenAIStatus] = useState<OpenAICredentialsStatus | null>(
    null
  );
  const [openAIStatusLoading, setOpenAIStatusLoading] = useState(true);
  const [openAIApiKey, setOpenAIApiKey] = useState("");
  const [openAISavingKey, setOpenAISavingKey] = useState(false);
  const [openAIRemoving, setOpenAIRemoving] = useState(false);
  const [openAIMessage, setOpenAIMessage] = useState<string | null>(null);
  const [apiTokens, setApiTokens] = useState<ApiTokenSummary[]>([]);
  const [apiTokensLoading, setApiTokensLoading] = useState(true);
  const [apiTokenLabel, setApiTokenLabel] = useState("");
  const [apiTokenMessage, setApiTokenMessage] = useState<string | null>(null);
  const [createdApiToken, setCreatedApiToken] = useState<string | null>(null);
  const [creatingApiToken, setCreatingApiToken] = useState(false);
  const [revokingApiTokenId, setRevokingApiTokenId] = useState<string | null>(
    null
  );
  const [telegramStatus, setTelegramStatus] = useState<{
    linked: boolean;
    telegramUsername?: string;
    linkedAt?: string;
  } | null>(null);
  const [telegramLoading, setTelegramLoading] = useState(true);
  const [telegramLinkCode, setTelegramLinkCode] = useState<string | null>(null);
  const [telegramMessage, setTelegramMessage] = useState<string | null>(null);
  const [generatingTelegramCode, setGeneratingTelegramCode] = useState(false);
  const [unlinkingTelegram, setUnlinkingTelegram] = useState(false);
  const [settingUpTelegramWebhook, setSettingUpTelegramWebhook] = useState(false);
  const [telegramWebhookUrl, setTelegramWebhookUrl] = useState<string | null>(
    null
  );
  const [telegramWebhookStatus, setTelegramWebhookStatus] =
    useState<TelegramWebhookStatus | null>(null);
  const [telegramWebhookStatusLoading, setTelegramWebhookStatusLoading] =
    useState(false);
  const [canSetupTelegramWebhook, setCanSetupTelegramWebhook] = useState(true);
  const [telegramIntentSettings, setTelegramIntentSettings] =
    useState<TelegramIntentSettings | null>(null);
  const [telegramIntentSettingsLoading, setTelegramIntentSettingsLoading] =
    useState(true);
  const [telegramIntentSettingsSaving, setTelegramIntentSettingsSaving] =
    useState(false);
  const [telegramIntentSettingsMessage, setTelegramIntentSettingsMessage] =
    useState<string | null>(null);
  const [subrinaChatSettings, setSubrinaChatSettings] =
    useState<SubrinaChatSettings | null>(null);
  const [subrinaChatSettingsLoading, setSubrinaChatSettingsLoading] =
    useState(true);
  const [subrinaChatSettingsSaving, setSubrinaChatSettingsSaving] =
    useState(false);
  const [subrinaChatSettingsMessage, setSubrinaChatSettingsMessage] =
    useState<string | null>(null);
  const [subjectCatalog, setSubjectCatalog] = useState<string[]>([]);
  const [subjectCatalogLoading, setSubjectCatalogLoading] = useState(true);
  const [subjectCatalogSaving, setSubjectCatalogSaving] = useState(false);
  const [subjectCatalogMessage, setSubjectCatalogMessage] = useState<string | null>(
    null
  );
  const [newSubject, setNewSubject] = useState("");

  const loadOpenAIStatus = useCallback(async () => {
    setOpenAIStatusLoading(true);
    try {
      const res = await fetch("/api/ai/openai/credentials");
      const data = (await res.json()) as OpenAICredentialsStatus;
      if (res.ok) {
        setOpenAIStatus(data);
      } else {
        setOpenAIMessage("Failed to load OpenAI connection status.");
      }
    } catch {
      setOpenAIMessage("Failed to load OpenAI connection status.");
    } finally {
      setOpenAIStatusLoading(false);
    }
  }, []);

  const loadTelegramStatus = useCallback(async () => {
    setTelegramLoading(true);
    try {
      const res = await fetch("/api/telegram/link");
      const data = (await res.json().catch(() => ({}))) as {
        linked?: boolean;
        telegramUsername?: string;
        linkedAt?: string;
      };
      if (res.ok) {
        setTelegramStatus({
          linked: !!data.linked,
          telegramUsername: data.telegramUsername,
          linkedAt: data.linkedAt,
        });
      }
    } catch {
      // Silently fail — section will show as not loaded
    } finally {
      setTelegramLoading(false);
    }
  }, []);

  const loadTelegramWebhookStatus = useCallback(async () => {
    setTelegramWebhookStatusLoading(true);
    try {
      const res = await fetch("/api/telegram/setup");
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        expectedWebhookUrl?: string;
        webhook?: {
          url?: string;
          pending_update_count?: number;
          last_error_date?: number;
          last_error_message?: string;
          has_custom_certificate?: boolean;
        };
      };

      if (!res.ok || !data.ok) {
        if (res.status === 403) {
          setCanSetupTelegramWebhook(false);
        }
        setTelegramWebhookStatus(null);
        if (data.error) setTelegramMessage(data.error);
        return;
      }

      setCanSetupTelegramWebhook(true);
      setTelegramWebhookStatus({
        url: data.webhook?.url,
        pendingUpdateCount: data.webhook?.pending_update_count,
        lastErrorDate: data.webhook?.last_error_date,
        lastErrorMessage: data.webhook?.last_error_message,
        hasCustomCertificate: data.webhook?.has_custom_certificate,
        expectedWebhookUrl: data.expectedWebhookUrl,
      });
      setTelegramWebhookUrl(data.webhook?.url || null);
    } catch {
      setTelegramWebhookStatus(null);
    } finally {
      setTelegramWebhookStatusLoading(false);
    }
  }, []);

  const loadTelegramIntentSettings = useCallback(async () => {
    setTelegramIntentSettingsLoading(true);
    try {
      const res = await fetch("/api/telegram/intent-settings");
      const data = (await res.json().catch(() => ({}))) as TelegramIntentSettings & {
        error?: string;
      };
      if (!res.ok) {
        setTelegramIntentSettingsMessage(
          data.error || "Failed to load Telegram intent AI settings."
        );
        return;
      }
      setTelegramIntentSettings({
        ...data,
        generalAgentEnabled: Boolean(data.generalAgentEnabled),
        reasoningLevel: data.reasoningLevel ?? "off",
      });
    } catch {
      setTelegramIntentSettingsMessage(
        "Failed to load Telegram intent AI settings."
      );
    } finally {
      setTelegramIntentSettingsLoading(false);
    }
  }, []);

  const loadSubrinaChatSettings = useCallback(async () => {
    setSubrinaChatSettingsLoading(true);
    try {
      const res = await fetch("/api/chat/subrina/settings");
      const data = (await res.json().catch(() => ({}))) as SubrinaChatSettings & {
        error?: string;
      };
      if (!res.ok) {
        setSubrinaChatSettingsMessage(
          data.error || "Failed to load Subrina chat settings."
        );
        return;
      }
      setSubrinaChatSettings({
        ...data,
        streamingMode: "hybrid",
      });
    } catch {
      setSubrinaChatSettingsMessage("Failed to load Subrina chat settings.");
    } finally {
      setSubrinaChatSettingsLoading(false);
    }
  }, []);

  const loadApiTokens = useCallback(async () => {
    setApiTokensLoading(true);
    try {
      const res = await fetch("/api/auth/tokens");
      const data = (await res.json().catch(() => ({}))) as {
        tokens?: ApiTokenSummary[];
        error?: string;
      };
      if (!res.ok) {
        setApiTokenMessage(data.error || "Failed to load API tokens.");
      } else {
        setApiTokens(Array.isArray(data.tokens) ? data.tokens : []);
      }
    } catch {
      setApiTokenMessage("Failed to load API tokens.");
    } finally {
      setApiTokensLoading(false);
    }
  }, []);

  const loadSubjectCatalog = useCallback(async () => {
    setSubjectCatalogLoading(true);
    try {
      const res = await fetch("/api/settings/subjects");
      const data = (await res.json().catch(() => ({}))) as SubjectCatalogSettings & {
        error?: string;
      };
      if (!res.ok) {
        setSubjectCatalogMessage(data.error || "Failed to load subject catalog.");
        return;
      }
      setSubjectCatalog(Array.isArray(data.subjects) ? data.subjects : []);
    } catch {
      setSubjectCatalogMessage("Failed to load subject catalog.");
    } finally {
      setSubjectCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/semester")
      .then((res) => res.json())
      .then(setSemester);

    if (!isAIDisabled) {
      loadOpenAIStatus();
      loadSubrinaChatSettings();
    }
    if (!isTokenManagementDisabled) {
      loadApiTokens();
    }
    if (!isTelegramDisabled) {
      loadTelegramStatus();
      loadTelegramWebhookStatus();
      loadTelegramIntentSettings();
    }
    loadSubjectCatalog();
  }, [
    isAIDisabled,
    isTelegramDisabled,
    isTokenManagementDisabled,
    loadOpenAIStatus,
    loadApiTokens,
    loadTelegramStatus,
    loadTelegramWebhookStatus,
    loadTelegramIntentSettings,
    loadSubrinaChatSettings,
    loadSubjectCatalog,
  ]);

  useEffect(() => {
    const oauthResult = new URLSearchParams(window.location.search).get(
      "openaiOAuth"
    );
    if (!oauthResult) return;

    const messageMap: Record<string, string> = {
      connected: "OpenAI OAuth connected.",
      denied: "OpenAI OAuth was canceled.",
      invalid_state: "OpenAI OAuth failed security checks. Try again.",
      failed: "OpenAI OAuth failed. Please try again.",
      not_configured: "OpenAI OAuth is not configured on the server.",
      unauthorized: "You must be signed in to connect OpenAI OAuth.",
      disabled: "OpenAI OAuth is disabled in this demo environment.",
    };

    setOpenAIMessage(messageMap[oauthResult] ?? "OpenAI OAuth status updated.");
    loadOpenAIStatus();
    router.replace("/settings");
  }, [loadOpenAIStatus, router]);

  async function saveOpenAIKey() {
    if (isAIDisabled || isReadOnlyDemo) return;

    const trimmed = openAIApiKey.trim();
    if (!trimmed) return;

    setOpenAIMessage(null);
    setOpenAISavingKey(true);

    try {
      const res = await fetch("/api/ai/openai/credentials", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: trimmed }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setOpenAIMessage(data.error || "Failed to save OpenAI API key.");
      } else {
        setOpenAIApiKey("");
        setOpenAIMessage("OpenAI API key saved.");
        await loadOpenAIStatus();
      }
    } catch {
      setOpenAIMessage("Failed to save OpenAI API key.");
    } finally {
      setOpenAISavingKey(false);
    }
  }

  async function removeOpenAICredentials() {
    if (isAIDisabled || isReadOnlyDemo) return;

    setOpenAIMessage(null);
    setOpenAIRemoving(true);

    try {
      const res = await fetch("/api/ai/openai/credentials", {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setOpenAIMessage(data.error || "Failed to remove OpenAI credentials.");
      } else {
        setOpenAIMessage("OpenAI credentials removed.");
        await loadOpenAIStatus();
      }
    } catch {
      setOpenAIMessage("Failed to remove OpenAI credentials.");
    } finally {
      setOpenAIRemoving(false);
    }
  }

  function startOpenAIOAuth() {
    if (isAIDisabled) return;
    window.location.href = "/api/ai/openai/oauth/start";
  }

  function formatTimestamp(value: string | null): string {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString();
  }

  function formatUnixTimestamp(value?: number): string {
    if (!value) return "-";
    const date = new Date(value * 1000);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString();
  }

  async function createApiToken() {
    if (isTokenManagementDisabled || isReadOnlyDemo) return;

    const label = apiTokenLabel.trim();
    if (!label) return;

    setCreatingApiToken(true);
    setApiTokenMessage(null);
    setCreatedApiToken(null);
    try {
      const res = await fetch("/api/auth/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setApiTokenMessage(data.error || "Failed to create API token.");
      } else {
        setCreatedApiToken(data.token);
        setApiTokenLabel("");
        setApiTokenMessage("API token created. Copy it now.");
        await loadApiTokens();
      }
    } catch {
      setApiTokenMessage("Failed to create API token.");
    } finally {
      setCreatingApiToken(false);
    }
  }

  async function revokeApiToken(tokenId: string) {
    if (isTokenManagementDisabled || isReadOnlyDemo) return;

    setRevokingApiTokenId(tokenId);
    setApiTokenMessage(null);
    try {
      const res = await fetch(`/api/auth/tokens/${tokenId}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setApiTokenMessage(data.error || "Failed to revoke API token.");
      } else {
        setApiTokenMessage("API token revoked.");
        await loadApiTokens();
      }
    } catch {
      setApiTokenMessage("Failed to revoke API token.");
    } finally {
      setRevokingApiTokenId(null);
    }
  }

  async function generateTelegramLinkCode() {
    if (isTelegramDisabled || isReadOnlyDemo) return;

    setGeneratingTelegramCode(true);
    setTelegramMessage(null);
    setTelegramLinkCode(null);
    try {
      const res = await fetch("/api/telegram/link", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.code) {
        setTelegramMessage(data.error || "Failed to generate link code.");
      } else {
        setTelegramLinkCode(data.code);
        setTelegramMessage("Link code generated. Send it to the bot.");
      }
    } catch {
      setTelegramMessage("Failed to generate link code.");
    } finally {
      setGeneratingTelegramCode(false);
    }
  }

  async function handleUnlinkTelegram() {
    if (isTelegramDisabled || isReadOnlyDemo) return;

    setUnlinkingTelegram(true);
    setTelegramMessage(null);
    try {
      const res = await fetch("/api/telegram/link", { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setTelegramMessage(data.error || "Failed to unlink Telegram.");
      } else {
        setTelegramMessage("Telegram account unlinked.");
        setTelegramLinkCode(null);
        await loadTelegramStatus();
      }
    } catch {
      setTelegramMessage("Failed to unlink Telegram.");
    } finally {
      setUnlinkingTelegram(false);
    }
  }

  async function setupTelegramWebhook() {
    if (isTelegramDisabled || isReadOnlyDemo) return;

    if (!canSetupTelegramWebhook) {
      setTelegramMessage("Missing admin permission for Telegram webhook setup.");
      return;
    }

    setSettingUpTelegramWebhook(true);
    setTelegramMessage(null);
    try {
      const res = await fetch("/api/telegram/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: window.location.origin }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        webhookUrl?: string;
        error?: string;
        telegramResponse?: {
          ok?: boolean;
          description?: string;
        };
      };

      if (!res.ok || !data.ok) {
        setTelegramMessage(
          data.error ||
            data.telegramResponse?.description ||
            "Failed to set Telegram webhook."
        );
      } else {
        setTelegramWebhookUrl(data.webhookUrl || null);
        setTelegramMessage("Telegram webhook configured.");
        await loadTelegramWebhookStatus();
      }
    } catch {
      setTelegramMessage("Failed to set Telegram webhook.");
    } finally {
      setSettingUpTelegramWebhook(false);
    }
  }

  async function saveTelegramIntentSettings() {
    if (isTelegramDisabled || isReadOnlyDemo) return;
    if (!telegramIntentSettings) return;

    setTelegramIntentSettingsSaving(true);
    setTelegramIntentSettingsMessage(null);

    try {
      const payload = {
        enabled: telegramIntentSettings.enabled,
        generalAgentEnabled: telegramIntentSettings.generalAgentEnabled,
        provider: telegramIntentSettings.provider,
        model: telegramIntentSettings.model.trim(),
        reasoningLevel: telegramIntentSettings.reasoningLevel,
        minConfidence: Number(telegramIntentSettings.minConfidence),
        timeoutMs: Number(telegramIntentSettings.timeoutMs),
        maxOccurrences: Number(telegramIntentSettings.maxOccurrences),
      };

      const res = await fetch("/api/telegram/intent-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as TelegramIntentSettings & {
        error?: string;
      };

      if (!res.ok) {
        setTelegramIntentSettingsMessage(
          data.error || "Failed to save Telegram intent AI settings."
        );
        return;
      }

      setTelegramIntentSettings(data);
      setTelegramIntentSettingsMessage("Telegram intent AI settings saved.");
    } catch {
      setTelegramIntentSettingsMessage(
        "Failed to save Telegram intent AI settings."
      );
    } finally {
      setTelegramIntentSettingsSaving(false);
    }
  }

  async function saveSubrinaChatSettings() {
    if (isAIDisabled || isReadOnlyDemo) return;
    if (!subrinaChatSettings) return;

    setSubrinaChatSettingsSaving(true);
    setSubrinaChatSettingsMessage(null);

    try {
      const payload = {
        enabled: subrinaChatSettings.enabled,
        retentionDays: Number(subrinaChatSettings.retentionDays),
      };

      const res = await fetch("/api/chat/subrina/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as SubrinaChatSettings & {
        error?: string;
      };

      if (!res.ok) {
        setSubrinaChatSettingsMessage(
          data.error || "Failed to save Subrina chat settings."
        );
        return;
      }

      setSubrinaChatSettings({
        ...data,
        streamingMode: "hybrid",
      });
      setSubrinaChatSettingsMessage("Subrina chat settings saved.");
    } catch {
      setSubrinaChatSettingsMessage("Failed to save Subrina chat settings.");
    } finally {
      setSubrinaChatSettingsSaving(false);
    }
  }

  function updateSubjectAt(index: number, value: string) {
    if (isReadOnlyDemo) return;

    setSubjectCatalog((current) =>
      current.map((subject, currentIndex) =>
        currentIndex === index ? value : subject
      )
    );
  }

  function removeSubjectAt(index: number) {
    if (isReadOnlyDemo) return;

    setSubjectCatalog((current) => current.filter((_, currentIndex) => currentIndex !== index));
  }

  function addSubject() {
    if (isReadOnlyDemo) return;

    const trimmed = newSubject.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    const exists = subjectCatalog.some((subject) => subject.trim().toLowerCase() === key);
    if (exists) {
      setNewSubject("");
      return;
    }
    setSubjectCatalog((current) => [...current, trimmed]);
    setNewSubject("");
  }

  async function saveSubjectCatalog() {
    if (isReadOnlyDemo) return;

    setSubjectCatalogSaving(true);
    setSubjectCatalogMessage(null);

    try {
      const res = await fetch("/api/settings/subjects", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjects: subjectCatalog }),
      });
      const data = (await res.json().catch(() => ({}))) as SubjectCatalogSettings & {
        error?: string;
      };
      if (!res.ok) {
        setSubjectCatalogMessage(data.error || "Failed to save subject catalog.");
        return;
      }
      setSubjectCatalog(Array.isArray(data.subjects) ? data.subjects : []);
      setSubjectCatalogMessage("Subject catalog saved.");
    } catch {
      setSubjectCatalogMessage("Failed to save subject catalog.");
    } finally {
      setSubjectCatalogSaving(false);
    }
  }

  async function handleSave() {
    if (isReadOnlyDemo) return;
    if (!semester) return;
    setSaving(true);
    setSaved(false);
    await fetch("/api/semester", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(semester),
    });
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  function addHoliday() {
    if (isReadOnlyDemo) return;
    if (!semester || !newHoliday) return;
    if (!semester.holidays.includes(newHoliday)) {
      setSemester({
        ...semester,
        holidays: [...semester.holidays, newHoliday].sort(),
      });
    }
    setNewHoliday("");
  }

  function removeHoliday(date: string) {
    if (isReadOnlyDemo) return;
    if (!semester) return;
    setSemester({
      ...semester,
      holidays: semester.holidays.filter((h) => h !== date),
    });
  }

  function updateProfileTime(
    profileId: string,
    index: number,
    key: "start" | "end",
    value: string
  ) {
    if (isReadOnlyDemo) return;
    if (!semester?.scheduleProfiles) return;
    const updatedProfiles = semester.scheduleProfiles.map((profile) => {
      if (profile.id !== profileId) return profile;
      const updatedTimes = [...profile.periodTimes];
      updatedTimes[index] = { ...updatedTimes[index], [key]: value };
      return { ...profile, periodTimes: updatedTimes };
    });
    setSemester({ ...semester, scheduleProfiles: updatedProfiles });
  }

  function updateDefaultTeacherProfile(
    teacherType: TeacherType,
    profileId: string
  ) {
    if (isReadOnlyDemo) return;
    if (!semester) return;
    setSemester({
      ...semester,
      defaultScheduleProfileByTeacherType: {
        ...(semester.defaultScheduleProfileByTeacherType ?? {}),
        [teacherType]: profileId,
      },
    });
  }

  function isProfileComplete(profile: NonNullable<SemesterConfig["scheduleProfiles"]>[number]) {
    return profile.periodTimes.every((period) => {
      const start = period.start?.trim();
      const end = period.end?.trim();
      return Boolean(start && end);
    });
  }

  if (!semester) {
    return <AppShell><div className="text-gray-500">Loading settings...</div></AppShell>;
  }

  return (
    <AppShell>
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Settings</h1>

      {isReadOnlyDemo ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Demo mode is read-only. Settings changes are disabled.
        </div>
      ) : null}
      {isAIDisabled ? (
        <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          AI and chat features are disabled for this demo environment.
        </div>
      ) : null}
      {isTelegramDisabled ? (
        <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          Telegram features are disabled for this demo environment.
        </div>
      ) : null}
      {isTokenManagementDisabled ? (
        <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          API token management is disabled for this demo environment.
        </div>
      ) : null}

      <div className="space-y-8">
        {/* Semester Config */}
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Semester Configuration
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Semester Name
              </label>
              <input
                type="text"
                value={semester.name}
                onChange={(e) =>
                  setSemester({ ...semester, name: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Default Max Subs/Week
              </label>
              <input
                type="number"
                value={semester.defaultMaxSubsPerWeek}
                onChange={(e) =>
                  setSemester({
                    ...semester,
                    defaultMaxSubsPerWeek: Number(e.target.value),
                  })
                }
                min={0}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={semester.startDate}
                onChange={(e) =>
                  setSemester({ ...semester, startDate: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={semester.endDate}
                onChange={(e) =>
                  setSemester({ ...semester, endDate: e.target.value })
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </section>

        {/* OpenAI Parsing */}
        {!isAIDisabled && (
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            OpenAI CSV Parser Access
          </h2>

          <div className="space-y-4">
            <div className="text-sm text-gray-600">
              {openAIStatusLoading ? (
                "Loading OpenAI connection status..."
              ) : openAIStatus?.connected ? (
                <>
                  Connected via{" "}
                  <span className="font-medium text-gray-900">
                    {openAIStatus.mode === "oauth" ? "OAuth" : "API key"}
                  </span>
                  .
                </>
              ) : (
                "No OpenAI credential connected for this account."
              )}
            </div>

            {openAIStatus?.mode === "oauth" && openAIStatus.connected && (
              <div className="text-xs text-gray-500 space-y-1">
                <p>Connected: {formatTimestamp(openAIStatus.connectedAt)}</p>
                <p>Token expiry: {formatTimestamp(openAIStatus.expiresAt)}</p>
              </div>
            )}

            {openAIMessage && (
              <div className="px-3 py-2 text-sm rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                {openAIMessage}
              </div>
            )}

            <div className="rounded-lg border border-gray-200 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-gray-900">
                Option 1: Use OpenAI API Key
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={openAIApiKey}
                  onChange={(e) => setOpenAIApiKey(e.target.value)}
                  placeholder="sk-..."
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={saveOpenAIKey}
                  disabled={openAISavingKey || !openAIApiKey.trim()}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                  {openAISavingKey ? "Saving..." : "Save API Key"}
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-gray-200 p-4 space-y-3">
              <h3 className="text-sm font-semibold text-gray-900">
                Option 2: Connect OpenAI OAuth
              </h3>
              <p className="text-xs text-gray-500">
                OAuth availability and API usage depend on your OpenAI account
                entitlements.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={startOpenAIOAuth}
                  disabled={!openAIStatus?.oauthConfigured}
                  className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-black disabled:opacity-50"
                >
                  Connect OpenAI
                </button>
                <button
                  type="button"
                  onClick={removeOpenAICredentials}
                  disabled={openAIRemoving || !openAIStatus?.connected}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
                >
                  {openAIRemoving ? "Removing..." : "Remove OpenAI Connection"}
                </button>
              </div>
              {!openAIStatus?.oauthConfigured && (
                <p className="text-xs text-amber-700">
                  OAuth is not configured on the server. Set the OpenAI OAuth
                  environment variables first.
                </p>
              )}
            </div>
          </div>
        </section>
        )}

        {/* API Tokens */}
        {!isTokenManagementDisabled && (
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            API Tokens (CLI / Agent Access)
          </h2>

          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Create bearer tokens for CLI tools and automation agents. Tokens
              expire after 90 days.
            </p>

            {apiTokenMessage && (
              <div className="px-3 py-2 text-sm rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                {apiTokenMessage}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={apiTokenLabel}
                onChange={(e) => setApiTokenLabel(e.target.value)}
                placeholder="Token label (e.g. Ops Agent)"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={createApiToken}
                disabled={creatingApiToken || !apiTokenLabel.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {creatingApiToken ? "Creating..." : "Create Token"}
              </button>
            </div>

            {createdApiToken && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <p className="text-xs font-medium text-amber-800 mb-1">
                  Copy this token now. It will only be shown once.
                </p>
                <code className="text-xs break-all text-amber-900">
                  {createdApiToken}
                </code>
              </div>
            )}

            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <div className="grid grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2 px-3 py-2 bg-gray-50 text-[11px] font-semibold text-gray-600 uppercase tracking-wide">
                <span>Label</span>
                <span>Status</span>
                <span>Created</span>
                <span>Last Used</span>
                <span />
              </div>
              {apiTokensLoading ? (
                <div className="px-3 py-3 text-sm text-gray-500">
                  Loading tokens...
                </div>
              ) : apiTokens.length === 0 ? (
                <div className="px-3 py-3 text-sm text-gray-500">
                  No API tokens yet.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {apiTokens.map((token) => (
                    <div
                      key={token.id}
                      className="grid grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2 px-3 py-2 text-xs items-center"
                    >
                      <div>
                        <p className="font-medium text-gray-900">{token.label}</p>
                        <p className="text-[11px] text-gray-500">
                          Expires {formatTimestamp(token.expiresAt)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium w-fit ${
                          token.status === "active"
                            ? "bg-green-100 text-green-800"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {token.status}
                      </span>
                      <span className="text-gray-600">
                        {formatTimestamp(token.createdAt)}
                      </span>
                      <span className="text-gray-600">
                        {formatTimestamp(token.lastUsedAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => revokeApiToken(token.id)}
                        disabled={
                          token.status !== "active" ||
                          revokingApiTokenId === token.id
                        }
                        className="px-2 py-1 rounded bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
                      >
                        {revokingApiTokenId === token.id ? "Revoking..." : "Revoke"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
        )}

        {/* Telegram Integration */}
        {!isTelegramDisabled && (
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Telegram Bot Integration
          </h2>

          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Connect your Telegram account to report absences and get
              substitute suggestions via chat.
            </p>

            <div className="text-sm text-gray-600">
              {telegramLoading ? (
                "Loading Telegram link status..."
              ) : telegramStatus?.linked ? (
                <>
                  Linked to{" "}
                  <span className="font-medium text-gray-900">
                    {telegramStatus.telegramUsername
                      ? `@${telegramStatus.telegramUsername}`
                      : "Telegram"}
                  </span>
                  {telegramStatus.linkedAt && (
                    <> since {formatTimestamp(telegramStatus.linkedAt)}</>
                  )}
                </>
              ) : (
                "Not linked to any Telegram account."
              )}
            </div>

            {telegramMessage && (
              <div className="px-3 py-2 text-sm rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                {telegramMessage}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={setupTelegramWebhook}
                disabled={settingUpTelegramWebhook || !canSetupTelegramWebhook}
                className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-black disabled:opacity-50"
              >
                {settingUpTelegramWebhook ? "Setting up..." : "Setup Webhook"}
              </button>
              <button
                type="button"
                onClick={generateTelegramLinkCode}
                disabled={generatingTelegramCode}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {generatingTelegramCode
                  ? "Generating..."
                  : "Generate Link Code"}
              </button>
              <button
                type="button"
                onClick={handleUnlinkTelegram}
                disabled={
                  unlinkingTelegram || !telegramStatus?.linked
                }
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
              >
                {unlinkingTelegram ? "Unlinking..." : "Unlink Telegram"}
              </button>
            </div>

            {telegramWebhookUrl && (
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                <p className="text-xs font-medium text-gray-700 mb-1">
                  Active webhook URL:
                </p>
                <code className="text-xs font-mono break-all text-gray-900">
                  {telegramWebhookUrl}
                </code>
              </div>
            )}

            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700 space-y-1">
              <p className="font-medium text-gray-800">Webhook Status</p>
              {telegramWebhookStatusLoading ? (
                <p>Loading webhook status...</p>
              ) : telegramWebhookStatus ? (
                <>
                  <p>
                    Current URL:{" "}
                    <span className="font-mono break-all">
                      {telegramWebhookStatus.url || "-"}
                    </span>
                  </p>
                  <p>
                    Expected URL:{" "}
                    <span className="font-mono break-all">
                      {telegramWebhookStatus.expectedWebhookUrl || "-"}
                    </span>
                  </p>
                  <p>
                    Pending updates: {telegramWebhookStatus.pendingUpdateCount ?? 0}
                  </p>
                  <p>
                    Custom certificate:{" "}
                    {telegramWebhookStatus.hasCustomCertificate ? "Yes" : "No"}
                  </p>
                  <p>
                    Last error:{" "}
                    {telegramWebhookStatus.lastErrorMessage
                      ? `${telegramWebhookStatus.lastErrorMessage} (${formatUnixTimestamp(
                          telegramWebhookStatus.lastErrorDate
                        )})`
                      : "None"}
                  </p>
                </>
              ) : (
                <p>Status unavailable.</p>
              )}
            </div>

            {telegramLinkCode && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <p className="text-xs font-medium text-amber-800 mb-1">
                  Send this command to the Telegram bot:
                </p>
                <code className="text-sm font-mono break-all text-amber-900">
                  /link {telegramLinkCode}
                </code>
                <p className="text-xs text-amber-700 mt-1">
                  This code expires in 5 minutes.
                </p>
              </div>
            )}
          </div>
        </section>
        )}

        {/* Telegram Intent AI */}
        {!isTelegramDisabled && (
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Telegram Intent AI
          </h2>

          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Configure how Telegram messages are parsed and routed by AI. API keys
              are still read from server environment secrets.
            </p>

            {telegramIntentSettingsMessage && (
              <div className="px-3 py-2 text-sm rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                {telegramIntentSettingsMessage}
              </div>
            )}

            {telegramIntentSettingsLoading || !telegramIntentSettings ? (
              <p className="text-sm text-gray-500">
                Loading Telegram intent AI settings...
              </p>
            ) : (
              <div className="space-y-4">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={telegramIntentSettings.enabled}
                    onChange={(e) =>
                      setTelegramIntentSettings({
                        ...telegramIntentSettings,
                        enabled: e.target.checked,
                      })
                    }
                    className="rounded border-gray-300"
                  />
                  Enable AI parsing for Telegram absence reports
                </label>

                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={telegramIntentSettings.generalAgentEnabled}
                    onChange={(e) =>
                      setTelegramIntentSettings({
                        ...telegramIntentSettings,
                        generalAgentEnabled: e.target.checked,
                      })
                    }
                    className="rounded border-gray-300"
                  />
                  Enable Telegram General Agent (availability queries + Q&A)
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Provider
                    </label>
                    <select
                      value={telegramIntentSettings.provider ?? "__default__"}
                      onChange={(e) =>
                        setTelegramIntentSettings({
                          ...telegramIntentSettings,
                          provider:
                            e.target.value === "__default__"
                              ? null
                              : (e.target.value as TelegramIntentSettings["provider"]),
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="__default__">
                        Use global default (AI_PROVIDER)
                      </option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="openai">OpenAI</option>
                      <option value="anthropic">Anthropic</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Model (optional)
                    </label>
                    <input
                      type="text"
                      value={telegramIntentSettings.model}
                      onChange={(e) =>
                        setTelegramIntentSettings({
                          ...telegramIntentSettings,
                          model: e.target.value,
                        })
                      }
                      placeholder="x-ai/grok-4.1-fast"
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Reasoning Level
                    </label>
                    <select
                      value={telegramIntentSettings.reasoningLevel}
                      onChange={(e) =>
                        setTelegramIntentSettings({
                          ...telegramIntentSettings,
                          reasoningLevel: e.target.value as TelegramIntentSettings["reasoningLevel"],
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="off">Off</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Minimum Confidence (0-1)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={telegramIntentSettings.minConfidence}
                      onChange={(e) =>
                        setTelegramIntentSettings({
                          ...telegramIntentSettings,
                          minConfidence: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Timeout (ms)
                    </label>
                    <input
                      type="number"
                      min={1000}
                      max={60000}
                      step={100}
                      value={telegramIntentSettings.timeoutMs}
                      onChange={(e) =>
                        setTelegramIntentSettings({
                          ...telegramIntentSettings,
                          timeoutMs: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Max Occurrences
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={telegramIntentSettings.maxOccurrences}
                      onChange={(e) =>
                        setTelegramIntentSettings({
                          ...telegramIntentSettings,
                          maxOccurrences: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={saveTelegramIntentSettings}
                    disabled={telegramIntentSettingsSaving}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    {telegramIntentSettingsSaving ? "Saving..." : "Save Telegram Intent AI"}
                  </button>
                  {telegramIntentSettings.updatedAt && (
                    <span className="text-xs text-gray-500">
                      Updated {formatTimestamp(telegramIntentSettings.updatedAt)}
                      {telegramIntentSettings.updatedBy
                        ? ` by ${telegramIntentSettings.updatedBy}`
                        : ""}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        {/* Subrina In-App Chat */}
        {!isAIDisabled && (
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Subrina In-App Chat
          </h2>

          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Control the web chat experience at <code>/chat</code>. This flag is
              independent from Telegram agent settings.
            </p>

            {subrinaChatSettingsMessage && (
              <div className="px-3 py-2 text-sm rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                {subrinaChatSettingsMessage}
              </div>
            )}

            {subrinaChatSettingsLoading || !subrinaChatSettings ? (
              <p className="text-sm text-gray-500">
                Loading Subrina chat settings...
              </p>
            ) : (
              <div className="space-y-4">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={subrinaChatSettings.enabled}
                    onChange={(e) =>
                      setSubrinaChatSettings({
                        ...subrinaChatSettings,
                        enabled: e.target.checked,
                      })
                    }
                    className="rounded border-gray-300"
                  />
                  Enable Subrina in-app chat
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Retention Days
                    </label>
                    <input
                      type="number"
                      min={7}
                      max={90}
                      value={subrinaChatSettings.retentionDays}
                      onChange={(e) =>
                        setSubrinaChatSettings({
                          ...subrinaChatSettings,
                          retentionDays: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      Stored chat history retention window (7-90 days).
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Streaming Mode
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={subrinaChatSettings.streamingMode}
                      className="w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-lg text-sm text-gray-600"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      Hybrid mode: live streaming for Q&A, final responses for
                      operational actions.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={saveSubrinaChatSettings}
                    disabled={subrinaChatSettingsSaving}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    {subrinaChatSettingsSaving ? "Saving..." : "Save Subrina Chat"}
                  </button>
                  {subrinaChatSettings.updatedAt && (
                    <span className="text-xs text-gray-500">
                      Updated {formatTimestamp(subrinaChatSettings.updatedAt)}
                      {subrinaChatSettings.updatedBy
                        ? ` by ${subrinaChatSettings.updatedBy}`
                        : ""}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        {/* Schedule Profiles */}
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Schedule Profiles
          </h2>
          <div className="space-y-6">
            {(semester.scheduleProfiles ?? []).map((profile) => (
              <div key={profile.id} className="rounded-lg border border-gray-200 p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-gray-900">
                    {profile.name} ({profile.id})
                  </h3>
                  <span
                    className={`text-xs px-2 py-1 rounded ${
                      isProfileComplete(profile)
                        ? "bg-green-100 text-green-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {isProfileComplete(profile) ? "Complete" : "Incomplete"}
                  </span>
                </div>
                <div className="space-y-2">
                  {profile.periodTimes.map((pt, index) => (
                    <div key={`${profile.id}-${index}`} className="flex items-center gap-3">
                      <span className="text-sm font-medium text-gray-600 w-20">
                        {profile.periodLabels[index] ?? `Period ${index + 1}`}
                      </span>
                      <input
                        type="text"
                        value={pt.start}
                        onChange={(e) =>
                          updateProfileTime(profile.id, index, "start", e.target.value)
                        }
                        className="px-2 py-1 border border-gray-300 rounded text-sm w-24"
                        placeholder="08:00"
                      />
                      <span className="text-gray-400">to</span>
                      <input
                        type="text"
                        value={pt.end}
                        onChange={(e) =>
                          updateProfileTime(profile.id, index, "end", e.target.value)
                        }
                        className="px-2 py-1 border border-gray-300 rounded text-sm w-24"
                        placeholder="08:50"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Default Profile Mapping */}
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Default Teacher Profile Mapping
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(
              [
                "secondary_teacher",
                "elementary_teacher",
                "preschool_prek_teacher",
                "teacher_assistant",
                "ell_teacher",
                "specials_teacher",
              ] as TeacherType[]
            ).map((type) => (
              <label key={type} className="text-sm text-gray-700">
                <span className="block mb-1 font-medium">{type}</span>
                <select
                  value={
                    semester.defaultScheduleProfileByTeacherType?.[type] ?? "secondary"
                  }
                  onChange={(e) => updateDefaultTeacherProfile(type, e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  {(semester.scheduleProfiles ?? []).map((profile) => (
                    <option key={`${type}-${profile.id}`} value={profile.id}>
                      {profile.name} ({profile.id})
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>

        {/* Holidays */}
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Holidays (No School)
          </h2>
          <div className="flex gap-2 mb-3">
            <input
              type="date"
              value={newHoliday}
              onChange={(e) => setNewHoliday(e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={addHoliday}
              className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
            >
              Add Holiday
            </button>
          </div>
          {semester.holidays.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {semester.holidays.map((h) => (
                <span
                  key={h}
                  className="px-3 py-1 bg-amber-50 text-amber-800 rounded-full text-xs font-medium cursor-pointer hover:bg-amber-100"
                  onClick={() => removeHoliday(h)}
                >
                  {h} x
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">No holidays configured.</p>
          )}
        </section>

        {/* Subject Catalog */}
        <section
          className={`bg-white rounded-xl border border-gray-200 p-6 ${
            isReadOnlyDemo ? "pointer-events-none opacity-70" : ""
          }`}
        >
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Subject Catalog
          </h2>
          <p className="text-sm text-gray-600 mb-4">
            Manage canonical subjects used across teacher schedules and absence reporting.
          </p>

          {subjectCatalogMessage ? (
            <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
              {subjectCatalogMessage}
            </div>
          ) : null}

          {subjectCatalogLoading ? (
            <p className="text-sm text-gray-500">Loading subjects...</p>
          ) : (
            <div className="space-y-2">
              {subjectCatalog.map((subject, index) => (
                <div key={`subject-${index}`} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={subject}
                    onChange={(event) => updateSubjectAt(index, event.target.value)}
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => removeSubjectAt(index)}
                    className="px-3 py-2 bg-red-50 text-red-700 rounded-lg text-sm hover:bg-red-100"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex items-center gap-2">
            <input
              type="text"
              value={newSubject}
              onChange={(event) => setNewSubject(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addSubject();
                }
              }}
              placeholder="Add subject..."
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={addSubject}
              className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
            >
              Add
            </button>
            <button
              type="button"
              onClick={saveSubjectCatalog}
              disabled={subjectCatalogSaving}
              className="px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50"
            >
              {subjectCatalogSaving ? "Saving..." : "Save Subjects"}
            </button>
          </div>
        </section>

        {/* Save */}
        <div className="flex items-center gap-3">
          <button
            onClick={handleSave}
            disabled={saving || isReadOnlyDemo}
            className="px-6 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Settings"}
          </button>
          {saved && (
            <span className="text-sm text-green-600">Settings saved!</span>
          )}
        </div>
      </div>
    </div>
    </AppShell>
  );
}
