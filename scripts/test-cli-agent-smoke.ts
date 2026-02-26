import { spawnSync } from "node:child_process";

type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  bearerToken?: string;
  sessionCookie?: string;
}

interface ResponseResult<T = unknown> {
  status: number;
  json: T | null;
  text: string;
}

function formatToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function logStep(message: string) {
  console.log(`\n[smoke] ${message}`);
}

async function requestJson<T = unknown>(
  baseUrl: string,
  path: string,
  options: RequestOptions = {}
): Promise<ResponseResult<T>> {
  const headers: Record<string, string> = {};
  if (options.bearerToken) {
    headers.Authorization = `Bearer ${options.bearerToken}`;
  }
  if (options.sessionCookie) {
    headers.Cookie = `session=${options.sessionCookie}`;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await res.text();
  let parsed: T | null = null;
  try {
    parsed = text ? (JSON.parse(text) as T) : null;
  } catch {
    parsed = null;
  }

  return { status: res.status, json: parsed, text };
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function runCliCommand(args: string[], env: Record<string, string>) {
  const cmd = spawnSync("npm", ["run", "cli", "--", ...args], {
    env: { ...process.env, ...env },
    stdio: "pipe",
    encoding: "utf8",
  });

  if (cmd.status !== 0) {
    throw new Error(
      `CLI command failed: npm run cli -- ${args.join(" ")}\n${cmd.stderr || cmd.stdout}`
    );
  }
  return (cmd.stdout || "").trim();
}

async function main() {
  const baseUrl = (process.env.SUBBOT_BASE_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
  const apiToken = process.env.SUBBOT_API_TOKEN?.trim() ?? "";
  const sessionCookie = process.env.SUBBOT_SESSION_COOKIE?.trim() ?? "";
  const today = formatToday();

  assert(
    apiToken.length > 0,
    "Missing SUBBOT_API_TOKEN. Set a valid app-issued API token."
  );

  logStep(`Using base URL: ${baseUrl}`);

  logStep("Bearer auth: /api/auth/me");
  const me = await requestJson<{
    uid: string;
    email: string;
    authMethod: string;
  }>(baseUrl, "/api/auth/me", { bearerToken: apiToken });
  assert(me.status === 200, `Expected 200 from /api/auth/me, got ${me.status}`);
  assert(me.json?.uid, "Expected uid in /api/auth/me response");
  assert(
    me.json?.authMethod === "api_token",
    `Expected authMethod=api_token, got ${me.json?.authMethod}`
  );

  logStep("Core reads: /api/teachers, /api/absences, /api/stats");
  const teachersRes = await requestJson<Array<{ id: string; subjects: string[] }>>(
    baseUrl,
    "/api/teachers",
    { bearerToken: apiToken }
  );
  assert(teachersRes.status === 200, `Expected 200 from /api/teachers, got ${teachersRes.status}`);
  const teachers = teachersRes.json ?? [];

  const absencesRes = await requestJson(baseUrl, `/api/absences?date=${today}`, {
    bearerToken: apiToken,
  });
  assert(absencesRes.status === 200, `Expected 200 from /api/absences, got ${absencesRes.status}`);

  const statsRes = await requestJson(baseUrl, "/api/stats", {
    bearerToken: apiToken,
  });
  assert(statsRes.status === 200, `Expected 200 from /api/stats, got ${statsRes.status}`);

  logStep("Matching endpoint");
  const matchingRes = await requestJson(baseUrl, "/api/matching", {
    method: "POST",
    bearerToken: apiToken,
    body: {
      date: today,
      periods: [1],
      subjectNeeded: "English",
      excludeTeacherId: "00000000-0000-0000-0000-000000000000",
    },
  });
  assert(matchingRes.status === 200, `Expected 200 from /api/matching, got ${matchingRes.status}`);

  if (teachers.length > 0) {
    logStep("Core write flow: create absence -> assign -> cleanup delete");
    const absentTeacher = teachers[0];
    const subject = absentTeacher.subjects?.[0] || "English";

    const created = await requestJson<{ id: string }>(baseUrl, "/api/absences", {
      method: "POST",
      bearerToken: apiToken,
      body: {
        teacherId: absentTeacher.id,
        date: today,
        periods: [1],
        subjectNeeded: subject,
        className: "Smoke Test Class",
        notes: "CLI agent smoke test",
      },
    });
    assert(created.status === 201, `Expected 201 from create absence, got ${created.status}`);
    assert(created.json?.id, "Expected absence id after create");

    const absenceId = created.json!.id;
    const assign = await requestJson(baseUrl, `/api/absences/${absenceId}/assign`, {
      method: "POST",
      bearerToken: apiToken,
      body: {
        subTeacherId: absentTeacher.id,
        periods: [1],
        notificationMethod: [],
      },
    });
    assert(assign.status === 200, `Expected 200 from assign, got ${assign.status}`);

    const cleanup = await requestJson(baseUrl, `/api/absences/${absenceId}`, {
      method: "DELETE",
      bearerToken: apiToken,
    });
    assert(cleanup.status === 200, `Expected 200 from cleanup delete, got ${cleanup.status}`);
  } else {
    logStep("No teachers available, skipping create/assign/delete write flow.");
  }

  logStep("CLI command smoke checks");
  const cliEnv = {
    SUBBOT_BASE_URL: baseUrl,
    SUBBOT_API_TOKEN: apiToken,
  };
  runCliCommand(["auth", "whoami", "--json"], cliEnv);
  runCliCommand(["teachers", "list", "--json"], cliEnv);
  runCliCommand(["absences", "list", `--date=${today}`, "--json"], cliEnv);

  if (sessionCookie) {
    logStep("Session-auth token lifecycle: list -> create -> validate -> revoke");

    const listBefore = await requestJson<{ tokens?: Array<{ id: string }> }>(
      baseUrl,
      "/api/auth/tokens",
      { sessionCookie }
    );
    assert(
      listBefore.status === 200,
      `Expected 200 from /api/auth/tokens (session), got ${listBefore.status}`
    );

    const createdToken = await requestJson<{
      token?: string;
      tokenSummary?: { id: string };
    }>(baseUrl, "/api/auth/tokens", {
      method: "POST",
      sessionCookie,
      body: { label: `smoke-${Date.now()}` },
    });
    assert(createdToken.status === 201, `Expected 201 from token create, got ${createdToken.status}`);
    assert(createdToken.json?.token, "Expected plaintext token on create");
    assert(createdToken.json?.tokenSummary?.id, "Expected token id on create");

    const freshToken = createdToken.json!.token!;
    const freshTokenId = createdToken.json!.tokenSummary!.id;

    const meViaFreshToken = await requestJson(baseUrl, "/api/auth/me", {
      bearerToken: freshToken,
    });
    assert(meViaFreshToken.status === 200, "Expected fresh token to authenticate");

    const revoked = await requestJson(baseUrl, `/api/auth/tokens/${freshTokenId}`, {
      method: "DELETE",
      sessionCookie,
    });
    assert(revoked.status === 200, `Expected 200 from token revoke, got ${revoked.status}`);

    const meViaRevokedToken = await requestJson(baseUrl, "/api/auth/me", {
      bearerToken: freshToken,
    });
    assert(
      meViaRevokedToken.status === 401,
      `Expected revoked token to fail with 401, got ${meViaRevokedToken.status}`
    );
  } else {
    logStep(
      "SUBBOT_SESSION_COOKIE not set; skipping session-only token management lifecycle checks."
    );
  }

  console.log("\n[smoke] PASS: CLI + token auth smoke checks succeeded.");
}

main().catch((error) => {
  console.error(`\n[smoke] FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
