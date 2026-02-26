import test from "node:test";
import assert from "node:assert/strict";
import { TelegramCliGateway } from "./agent/cli-gateway";

type SpawnResult = {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  error?: Error;
};

function createGateway(
  runner: (
    command: string,
    args: string[],
    options: {
      timeout: number;
      maxBuffer: number;
      env: Record<string, string | undefined>;
    }
  ) => SpawnResult
): TelegramCliGateway {
  return new TelegramCliGateway(
    {
      command: "node",
      prefixArgs: ["dist-cli/cli/index.js"],
      baseUrl: "http://localhost:3000",
      token: "token-123",
      timeoutMs: 5000,
      maxOutputBytes: 10_000,
    } as never,
    runner as never
  );
}

test("enforces command allowlist", () => {
  const gateway = createGateway(() => {
    throw new Error("runner should not execute");
  });

  assert.throws(() => {
    gateway.runAllowlisted("shell:exec" as never, []);
  }, /not allowlisted/i);
});

test("handles timeout/runner errors", () => {
  const gateway = createGateway(() => ({
    status: null,
    signal: "SIGTERM",
    stdout: "",
    stderr: "",
    error: new Error("Command timed out"),
  }));

  assert.throws(() => {
    gateway.teachersList("maria");
  }, /timed out|timeout/i);
});

test("handles malformed JSON output", () => {
  const gateway = createGateway(() => ({
    status: 0,
    signal: null,
    stdout: "this is not json",
    stderr: "",
  }));

  assert.throws(() => {
    gateway.teachersList();
  }, /non-JSON output|unexpected token/i);
});

test("handles non-zero exit status", () => {
  const gateway = createGateway(() => ({
    status: 1,
    signal: null,
    stdout: "",
    stderr: "boom",
  }));

  assert.throws(() => {
    gateway.teachersList();
  }, /exited with 1/i);
});

test("parses successful CLI JSON responses", () => {
  let observedArgs: string[] = [];
  const gateway = createGateway((_command, args) => {
    observedArgs = args;
    return {
      status: 0,
      signal: null,
      stdout: JSON.stringify([{ id: "t1", name: "Maria" }]),
      stderr: "",
    };
  });

  const rows = gateway.teachersList("maria");
  assert.deepEqual(rows, [{ id: "t1", name: "Maria" }]);
  assert.ok(observedArgs.includes("teachers"));
  assert.ok(observedArgs.includes("list"));
  assert.ok(observedArgs.includes("--json"));
  assert.ok(observedArgs.includes("--base-url"));
  assert.ok(observedArgs.includes("--token"));
});
