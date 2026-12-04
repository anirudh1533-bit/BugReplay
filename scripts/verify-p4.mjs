/**
 * P4 gate: generate a Playwright test from a recorded session, execute it with
 * the installed Playwright runner, and confirm the dashboard shows the result
 * (including a failed step and its Playwright error).
 *
 *   node scripts/verify-p4.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

const BASE = process.env.BUGREPLAY_WEB ?? "http://127.0.0.1:5173";
const API = "http://127.0.0.1:8787";
const FIXTURE = `${API}/fixtures/buggy-form.html`;
const SECOND = `${API}/fixtures/second.html`;

const token = (() => {
  try {
    return readFileSync(resolve("apps/server/data/api-token"), "utf8").trim();
  } catch {
    return "";
  }
})();

const authHeaders = {
  "content-type": "application/json",
  "x-bugreplay-client": "dashboard",
  "x-bugreplay-token": token,
};

const failures = [];
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(name);
}

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, { headers: authHeaders, ...options });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

/**
 * Reuse a previous gate session when it exists, so repeated runs do not fill
 * the dashboard with test rows.
 */
async function ensureSession({ title, url, events }) {
  const list = await api("/api/sessions");
  if (list.status !== 200) throw new Error(`session list failed (${list.status})`);
  const existing = (list.body.sessions ?? []).find((session) => session.title === title);
  if (existing) return existing.id;

  const created = await api("/api/sessions", {
    method: "POST",
    body: JSON.stringify({
      url,
      title,
      viewport: { width: 1100, height: 800 },
      userAgent: "BugReplay P4 gate",
      startedAt: Date.now(),
    }),
  });
  if (created.status !== 201) throw new Error(`session create failed (${created.status})`);
  const id = created.body.session.id;

  const ingested = await api(`/api/sessions/${id}/events`, {
    method: "POST",
    body: JSON.stringify({ batchId: "p4-gate", events }),
  });
  if (ingested.status !== 200) throw new Error(`event ingest failed (${ingested.status})`);

  await api(`/api/sessions/${id}/stop`, {
    method: "POST",
    body: JSON.stringify({ endedAt: Date.now() }),
  });
  return id;
}

const now = Date.now();
const positiveId = await ensureSession({
  title: "BugReplay P4 gate — replayable",
  url: FIXTURE,
  events: [
    { seq: 0, ts: now, type: "navigation", url: FIXTURE, data: { transitionType: "typed" } },
    {
      seq: 1,
      ts: now + 400,
      type: "input",
      url: FIXTURE,
      data: {
        selector: '[data-testid="email-input"]',
        tag: "input",
        testId: "email-input",
        value: "replay@example.com",
        masked: false,
        committed: true,
      },
    },
    {
      seq: 2,
      ts: now + 800,
      type: "input",
      url: FIXTURE,
      data: {
        selector: '[data-testid="password-input"]',
        tag: "input",
        testId: "password-input",
        value: "••••••",
        masked: true,
        committed: true,
      },
    },
    {
      seq: 3,
      ts: now + 1200,
      type: "click",
      url: FIXTURE,
      data: {
        selector: '[data-testid="submit-order"]',
        tag: "button",
        testId: "submit-order",
        text: "Place order",
        x: 281,
        y: 411,
      },
    },
  ],
});

const negativeId = await ensureSession({
  title: "BugReplay P4 gate — selector no longer exists",
  url: SECOND,
  events: [
    { seq: 0, ts: now, type: "navigation", url: SECOND, data: { transitionType: "typed" } },
    {
      seq: 1,
      ts: now + 500,
      type: "click",
      url: SECOND,
      data: {
        selector: '[data-testid="confirm-order"]',
        tag: "button",
        testId: "confirm-order",
        text: "Confirm order (removed)",
        x: 286,
        y: 176,
      },
    },
  ],
});

// --- API-level checks -------------------------------------------------------
const positive = await api(`/api/sessions/${positiveId}/replay`, { method: "POST" });
check("replay endpoint returns 200", positive.status === 200, `status ${positive.status}`);
const positiveRun = positive.body?.run;
check(
  "replayable session passes",
  positiveRun?.status === "passed",
  `status ${positiveRun?.status}, failed step ${positiveRun?.failedStep?.title ?? "none"}`,
);
check(
  "every replayable step ran",
  positiveRun?.steps?.length === 3 && positiveRun.steps.every((step) => step.status === "passed"),
  `${positiveRun?.steps?.map((step) => `${step.seq}:${step.status}`).join(", ")}`,
);
check(
  "masked password reported as unsupported",
  positiveRun?.unsupported?.some(
    (step) => step.title.includes("password-input") && /masked/.test(step.reason),
  ),
  `${positiveRun?.unsupported?.length ?? 0} unsupported: ${positiveRun?.unsupported
    ?.map((step) => step.title)
    .join("; ")}`,
);
check(
  "generated test is a real Playwright test file",
  Boolean(positiveRun?.testPath) &&
    existsSync(positiveRun.testPath) &&
    /import \{ test \} from "playwright\/test"/.test(positiveRun.testCode) &&
    /page\.goto\(/.test(positiveRun.testCode) &&
    /page\.locator\("\[data-testid=\\"submit-order\\"\]"\)\.click\(\)/.test(positiveRun.testCode),
  positiveRun?.testPath ?? "no path",
);
check(
  "replay output captured",
  typeof positiveRun?.output === "string" && positiveRun.output.length > 0,
  `${positiveRun?.output?.length ?? 0} chars`,
);

const negative = await api(`/api/sessions/${negativeId}/replay`, { method: "POST" });
const negativeRun = negative.body?.run;
check(
  "stale selector fails the replay",
  negativeRun?.status === "failed",
  `status ${negativeRun?.status}`,
);
check(
  "failed step identified",
  negativeRun?.failedStep?.seq === 1 && /confirm-order/.test(negativeRun.failedStep.title),
  negativeRun?.failedStep?.title ?? "none",
);
check(
  "Playwright error message captured",
  typeof negativeRun?.error === "string" && /Timeout|locator|waiting for/i.test(negativeRun.error),
  (negativeRun?.error ?? "").slice(0, 120).replace(/\s+/g, " "),
);

// --- Dashboard checks -------------------------------------------------------
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(String(error)));

try {
  await page.goto(`${BASE}/dashboard#${positiveId}`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-replay-panel]").waitFor({ timeout: 20_000 });
  check(
    "Replay button present in dashboard",
    (await page.locator("[data-replay-run]").count()) === 1,
  );

  await page.locator("[data-replay-run]").click();
  await page.waitForSelector('[data-replay-status="passed"]', { timeout: 90_000 });
  const unsupportedText = await page.locator("[data-replay-unsupported]").innerText();
  check(
    "dashboard shows passing replay and unsupported action",
    /password-input/.test(unsupportedText) && /masked/.test(unsupportedText),
    unsupportedText.split("\n").slice(0, 3).join(" / "),
  );

  await page.locator("[data-replay-code]").first().textContent().then((text) => {
    check(
      "dashboard shows the generated test",
      Boolean(text && text.includes("playwright/test") && text.includes("test.step")),
      `${text?.length ?? 0} chars`,
    );
  });
  await page.locator("[data-replay-output]").first().textContent().then((text) => {
    check("dashboard shows test output", Boolean(text && text.trim().length > 20), `${text?.trim().length ?? 0} chars`);
  });

  await page.goto(`${BASE}/dashboard#${negativeId}`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-replay-panel]").waitFor({ timeout: 20_000 });
  await page.locator("[data-replay-run]").click();
  await page.waitForSelector('[data-replay-status="failed"]', { timeout: 90_000 });

  const failedStepText = await page.locator("[data-replay-failed-step]").innerText();
  check(
    "dashboard shows the failed step",
    /confirm-order/.test(failedStepText),
    failedStepText.replace(/\s+/g, " "),
  );
  const errorText = await page.locator("[data-replay-error]").innerText();
  check(
    "dashboard shows the Playwright error",
    /Timeout|locator|waiting for/i.test(errorText),
    errorText.replace(/\s+/g, " ").slice(0, 140),
  );

  check(
    "no browser console errors",
    consoleErrors.length === 0,
    consoleErrors.length === 0 ? "0 errors" : consoleErrors.join(" | "),
  );
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.error(`\nP4 GATE FAILED: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\nP4 GATE PASSED");
