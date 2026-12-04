import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { ReplayRun, ReplayStep } from "@bugreplay/shared";
import { buildPlaywrightTest } from "./replay.js";
import { dataDir, getEvents, getSession } from "./store.js";

/**
 * Runs a generated Playwright test locally with the installed Playwright
 * package. Nothing leaves the machine and no paid service is involved.
 */

const repoRoot = resolve(dataDir, "..", "..", "..");
const replaysDir = resolve(dataDir, "replays");
const playwrightCli = resolve(repoRoot, "node_modules", "playwright", "cli.js");
const RUN_TIMEOUT_MS = 120_000;
const MAX_OUTPUT = 12_000;

const lastRuns = new Map<string, ReplayRun>();
const inFlight = new Set<string>();

export class ReplayBusyError extends Error {
  constructor(sessionId: string) {
    super(`a replay is already running for session ${sessionId}`);
    this.name = "ReplayBusyError";
  }
}

export class ReplayUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplayUnavailableError";
  }
}

export function getLastReplay(sessionId: string): ReplayRun | null {
  return lastRuns.get(sessionId) ?? null;
}

interface JsonStep {
  title?: string;
  duration?: number;
  error?: { message?: string };
  steps?: JsonStep[];
}

interface JsonResult {
  status?: string;
  duration?: number;
  error?: { message?: string };
  errors?: Array<{ message?: string }>;
  steps?: JsonStep[];
  stdout?: Array<{ text?: string }>;
}

interface JsonSpec {
  title?: string;
  ok?: boolean;
  tests?: Array<{ results?: JsonResult[] }>;
}

interface JsonSuite {
  specs?: JsonSpec[];
  suites?: JsonSuite[];
}

function collectSpecs(suites: JsonSuite[] | undefined, out: JsonSpec[]): JsonSpec[] {
  for (const suite of suites ?? []) {
    out.push(...(suite.specs ?? []));
    collectSpecs(suite.suites, out);
  }
  return out;
}

function collectSteps(steps: JsonStep[] | undefined, out: Map<string, JsonStep>): void {
  for (const step of steps ?? []) {
    if (step.title) out.set(step.title, step);
    collectSteps(step.steps, out);
  }
}

function trimOutput(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > MAX_OUTPUT ? `${trimmed.slice(0, MAX_OUTPUT)}\n… output truncated` : trimmed;
}

interface SpawnOutcome {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError: string | null;
}

function execute(
  cliPath: string,
  /** Repo-relative, forward-slash path: Playwright treats the argument as a regex. */
  testArg: string,
  outputDir: string,
  reportPath: string,
): Promise<SpawnOutcome> {
  return new Promise((resolvePromise) => {
    const child = spawn(
      process.execPath,
      [
        cliPath,
        "test",
        testArg,
        "--reporter=list,json",
        "--workers=1",
        "--retries=0",
        "--timeout=15000",
        "--output",
        outputDir,
      ],
      {
        cwd: repoRoot,
        env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, RUN_TIMEOUT_MS);

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({
        code: null,
        stdout,
        stderr,
        timedOut,
        spawnError: error.message,
      });
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr, timedOut, spawnError: null });
    });
  });
}

export async function runReplay(sessionId: string): Promise<ReplayRun> {
  const session = getSession(sessionId);
  if (!session) throw new ReplayUnavailableError(`no session ${sessionId}`);

  if (inFlight.has(sessionId)) throw new ReplayBusyError(sessionId);
  inFlight.add(sessionId);

  try {
    const generated = buildPlaywrightTest(session, getEvents(sessionId));
    const runId = randomUUID();
    const runDir = resolve(replaysDir, runId);
    mkdirSync(runDir, { recursive: true });

    const testPath = resolve(runDir, "replay.spec.ts");
    const reportPath = resolve(runDir, "report.json");
    const artifactsDir = resolve(runDir, "artifacts");
    writeFileSync(testPath, generated.testCode, "utf8");

    const startedAt = Date.now();

    if (!existsSync(playwrightCli)) {
      return finish({
        id: runId,
        sessionId,
        status: "error",
        startedAt,
        durationMs: 0,
        failedStep: null,
        error: `Playwright CLI not found at ${playwrightCli}. Run npm install first.`,
        steps: generated.steps.map((step) => ({
          seq: step.seq,
          title: step.title,
          status: "skipped" as const,
          error: null,
        })),
        unsupported: generated.unsupported,
        testCode: generated.testCode,
        testPath,
        output: "",
      });
    }

    const testArg = relative(repoRoot, testPath).split("\\").join("/");
    const outcome = await execute(playwrightCli, testArg, artifactsDir, reportPath);

    let report: JsonSuite | null = null;
    if (existsSync(reportPath)) {
      try {
        report = JSON.parse(readFileSync(reportPath, "utf8")) as JsonSuite;
      } catch {
        report = null;
      }
    }

    const readable = trimOutput(
      [
        outcome.stdout.trim(),
        outcome.stderr.trim(),
        outcome.timedOut ? `Replay timed out after ${RUN_TIMEOUT_MS / 1000}s.` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    );

    const spec = report ? collectSpecs(report.suites, [])[0] : undefined;
    const result = spec?.tests?.[0]?.results?.[0];

    if (!result) {
      const detail =
        outcome.spawnError ??
        (outcome.timedOut ? "the replay timed out" : "Playwright did not produce a test result");
      return finish({
        id: runId,
        sessionId,
        status: "error",
        startedAt,
        durationMs: Date.now() - startedAt,
        failedStep: null,
        error: `${detail} (exit code ${outcome.code ?? "none"})`,
        steps: generated.steps.map((step) => ({
          seq: step.seq,
          title: step.title,
          status: "skipped" as const,
          error: null,
        })),
        unsupported: generated.unsupported,
        testCode: generated.testCode,
        testPath,
        output:
          readable ||
          "Playwright reported no result. See the generated test and try running it directly with `npx playwright test`.",
      });
    }

    const stepMap = new Map<string, JsonStep>();
    collectSteps(result.steps, stepMap);

    const steps: ReplayStep[] = generated.steps.map((step) => {
      const observed = stepMap.get(step.title);
      if (!observed) return { seq: step.seq, title: step.title, status: "skipped", error: null };
      const message = observed.error?.message ?? null;
      return {
        seq: step.seq,
        title: step.title,
        status: message ? "failed" : "passed",
        error: message,
      };
    });

    const failed = steps.find((step) => step.status === "failed") ?? null;
    const passed = result.status === "passed" && spec?.ok !== false;
    const errorMessage = passed
      ? null
      : (result.error?.message ??
        result.errors?.[0]?.message ??
        failed?.error ??
        `Playwright finished with status ${result.status ?? "unknown"}`);

    const stdoutText = (result.stdout ?? [])
      .map((entry) => entry.text ?? "")
      .join("")
      .trim();

    return finish({
      id: runId,
      sessionId,
      status: passed ? "passed" : "failed",
      startedAt,
      durationMs: Date.now() - startedAt,
      failedStep: failed ? { seq: failed.seq, title: failed.title } : null,
      error: passed ? null : errorMessage,
      steps,
      unsupported: generated.unsupported,
      testCode: generated.testCode,
      testPath,
      output: trimOutput(
        [readable, stdoutText ? `Test stdout:\n${stdoutText}` : ""].filter(Boolean).join("\n\n"),
      ),
    });
  } finally {
    inFlight.delete(sessionId);
  }
}

function finish(run: ReplayRun): ReplayRun {
  lastRuns.set(run.sessionId, run);
  return run;
}
