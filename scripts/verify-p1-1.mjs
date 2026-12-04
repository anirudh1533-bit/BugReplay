import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const API = "http://127.0.0.1:8787";
const FIXTURE = `${API}/fixtures/buggy-form.html`;
const extensionPath = resolve("apps/extension/dist");
const profileDir = resolve(process.env.TEMP ?? "/tmp", "bugreplay-p11-profile");
const token = readFileSync(resolve("apps/server/data/api-token"), "utf8").trim();

const dashboardHeaders = {
  "content-type": "application/json",
  "x-bugreplay-client": "dashboard",
  "x-bugreplay-token": token,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const check = (condition, message) => {
  if (!condition) problems.push(message);
};

async function request(method, path, body, headers = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, json: await response.json().catch(() => null) };
}

const results = [];

// ---------------------------------------------------------------- security
const noHeader = await request("POST", "/api/sessions", {});
const foreignOrigin = await request("POST", "/api/sessions", {}, {
  "x-bugreplay-client": "dashboard",
  origin: "http://evil.example",
});
const noToken = await request("POST", "/api/sessions", {}, { "x-bugreplay-client": "dashboard" });
const badToken = await request("POST", "/api/sessions", {}, {
  "x-bugreplay-client": "dashboard",
  "x-bugreplay-token": "wrong",
});
const allowed = await request(
  "POST",
  "/api/sessions",
  {
    url: "about:blank",
    title: "idempotency-check",
    viewport: { width: 100, height: 100 },
    userAgent: "verify-p1.1",
    startedAt: Date.now(),
  },
  dashboardHeaders,
);

results.push(
  `security no-header        -> ${noHeader.status} ${noHeader.json?.error}`,
  `security foreign-origin   -> ${foreignOrigin.status} ${foreignOrigin.json?.error}`,
  `security missing-token    -> ${noToken.status} ${noToken.json?.error}`,
  `security bad-token        -> ${badToken.status} ${badToken.json?.error}`,
  `security valid-dashboard  -> ${allowed.status}`,
);

check(noHeader.status === 403, `no-header expected 403, got ${noHeader.status}`);
check(foreignOrigin.status === 403, `foreign origin expected 403, got ${foreignOrigin.status}`);
check(noToken.status === 401, `missing token expected 401, got ${noToken.status}`);
check(badToken.status === 401, `bad token expected 401, got ${badToken.status}`);
check(allowed.status === 201, `valid dashboard request expected 201, got ${allowed.status}`);

// ------------------------------------------------------------- idempotency
const idemSession = allowed.json?.session?.id;
if (!idemSession) {
  console.error("FAIL: could not create the idempotency session");
  process.exit(1);
}

const batchPrefix = `verify-${Date.now()}`;

const makeEvents = (seqs) =>
  seqs.map((seq) => ({
    seq,
    ts: Date.now(),
    type: "click",
    url: "about:blank",
    data: { marker: `event-${seq}` },
  }));

const batchA = await request(
  "POST",
  `/api/sessions/${idemSession}/events`,
  { batchId: `${batchPrefix}-a`, events: makeEvents([0, 1, 2]) },
  dashboardHeaders,
);
const batchARetry = await request(
  "POST",
  `/api/sessions/${idemSession}/events`,
  { batchId: `${batchPrefix}-a`, events: makeEvents([0, 1, 2]) },
  dashboardHeaders,
);
const partial = await request(
  "POST",
  `/api/sessions/${idemSession}/events`,
  { batchId: `${batchPrefix}-b`, events: makeEvents([2, 3]) },
  dashboardHeaders,
);
const gap = await request(
  "POST",
  `/api/sessions/${idemSession}/events`,
  { batchId: `${batchPrefix}-c`, events: makeEvents([10]) },
  dashboardHeaders,
);
const idemDetail = await request("GET", `/api/sessions/${idemSession}`, undefined, dashboardHeaders);

results.push(
  `idempotency first batch   -> ${batchA.status} accepted=${batchA.json?.accepted} nextSeq=${batchA.json?.nextSeq}`,
  `idempotency exact retry   -> ${batchARetry.status} accepted=${batchARetry.json?.accepted} duplicates=${batchARetry.json?.duplicates} replay=${batchARetry.json?.replay}`,
  `idempotency overlap       -> ${partial.status} accepted=${partial.json?.accepted} duplicates=${partial.json?.duplicates} nextSeq=${partial.json?.nextSeq}`,
  `idempotency gap           -> ${gap.status} ${gap.json?.error} (expected ${gap.json?.expectedSeq})`,
  `idempotency rows          -> ${idemDetail.json?.events?.length} events, nextSeq=${idemDetail.json?.nextSeq}`,
);

check(batchA.status === 200 && batchA.json?.accepted === 3, "first batch should accept 3 events");
check(
  batchARetry.status === 200 && batchARetry.json?.accepted === 0 && batchARetry.json?.replay === true,
  "exact retry must be acknowledged without inserting rows",
);
check(
  partial.status === 200 && partial.json?.accepted === 1 && partial.json?.duplicates === 1,
  "overlapping batch must insert only the missing event",
);
check(gap.status === 409 && gap.json?.error === "sequence-gap", "true gap must be rejected with 409");
check(idemDetail.json?.events?.length === 4, "idempotency session should hold exactly 4 events");
check(
  JSON.stringify(idemDetail.json?.events?.map((e) => e.seq)) === JSON.stringify([0, 1, 2, 3]),
  "idempotency session sequence must be 0,1,2,3",
);

// ------------------------------------------------- service worker restarts
await rm(profileDir, { recursive: true, force: true });

const context = await chromium.launchPersistentContext(profileDir, {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  viewport: { width: 1100, height: 800 },
});

let worker = context.serviceWorkers()[0];
if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 20000 });

const page = await context.newPage();
await page.goto(FIXTURE, { waitUntil: "load" });
await sleep(400);

const tabId = await worker.evaluate(async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.id ?? null;
});

const session = await worker.evaluate((id) => globalThis.__bugreplayControl.start(id), tabId);
await sleep(600);

await page.locator("[data-testid=email-input]").fill("restart@example.com");
await page.locator("[data-testid=submit-order]").click();
await sleep(900);

const beforeKill = await worker.evaluate(() => globalThis.__bugreplayControl.status());
results.push(`before kill               -> nextSeq=${beforeKill?.nextSeq} queued=${beforeKill?.queued}`);

// Terminate the service worker through CDP: this is a real MV3 suspension, the
// page and its content script stay alive.
const browser = context.browser();
let killStrategy = null;
const killAttempts = [];

// 1. ServiceWorker domain on the page target terminates the extension worker.
try {
  const session = await context.newCDPSession(page);
  await session.send("ServiceWorker.enable");
  await session.send("ServiceWorker.stopAllWorkers");
  await session.detach();
  killStrategy = "ServiceWorker.stopAllWorkers (page CDP session)";
} catch (error) {
  killAttempts.push(`page ServiceWorker: ${error.message}`);
}

// 2. Browser target: close the service worker target directly.
if (!killStrategy && browser) {
  try {
    const session = await browser.newBrowserCDPSession();
    const { targetInfos } = await session.send("Target.getTargets");
    const workers = targetInfos.filter(
      (target) => target.type === "service_worker" && String(target.url).includes("background.js"),
    );
    if (workers.length === 0) throw new Error("no extension service worker target found");
    for (const target of workers) {
      await session.send("Target.closeTarget", { targetId: target.targetId });
    }
    killStrategy = `Target.closeTarget x${workers.length}`;
  } catch (error) {
    killAttempts.push(`Target.closeTarget: ${error.message}`);
  }
}

if (!killStrategy) {
  console.error(`FAIL: could not terminate the service worker: ${killAttempts.join(" | ")}`);
  await context.close();
  process.exit(1);
}

await sleep(1500);

let workerTerminated = false;
try {
  await Promise.race([
    worker.evaluate(() => 1),
    sleep(4000).then(() => {
      throw new Error("worker still responsive");
    }),
  ]);
} catch {
  workerTerminated = true;
}
results.push(`worker terminated         -> ${workerTerminated} (${killStrategy})`);
check(workerTerminated, "service worker was not terminated, restart was not exercised");

const killTs = Date.now();

// Real user input from the still-alive content script wakes the terminated worker.
await page.locator("[data-testid=notes-input]").click();
await page.locator("[data-testid=notes-input]").pressSequentially("after restart", { delay: 30 });
await page.locator("[data-testid=submit-order]").click();

let restarted = null;
const deadline = Date.now() + 20000;
while (Date.now() < deadline && !restarted) {
  for (const candidate of context.serviceWorkers()) {
    try {
      const status = await Promise.race([
        candidate.evaluate(() => globalThis.__bugreplayControl?.status?.() ?? null),
        sleep(2000).then(() => {
          throw new Error("evaluate timeout");
        }),
      ]);
      if (status && status.sessionId) {
        restarted = { worker: candidate, status };
        break;
      }
    } catch {
      /* worker target not ready yet */
    }
  }
  if (!restarted) await sleep(500);
}

if (!restarted) {
  console.error("FAIL: the service worker never resumed after termination");
  console.error(`workers seen: ${context.serviceWorkers().map((w) => w.url()).join(", ") || "none"}`);
  await context.close();
  process.exit(1);
}

results.push(`service worker restarted  -> ${restarted.worker.url()}`);
const resumed = restarted.status;
results.push(
  `after restart             -> session=${resumed?.sessionId === session.id ? "same" : "DIFFERENT"} nextSeq=${resumed?.nextSeq}`,
);
check(resumed?.sessionId === session.id, "resumed worker lost the session id");
check(
  typeof resumed?.nextSeq === "number" && resumed.nextSeq > (beforeKill?.nextSeq ?? 0),
  "sequence did not continue after restart",
);

await restarted.worker.evaluate(() => globalThis.__bugreplayControl.stop());
await sleep(400);
await context.close();

const detail = await request("GET", `/api/sessions/${session.id}`, undefined, dashboardHeaders);
const events = detail.json?.events ?? [];
const seqs = events.map((event) => event.seq);
const contiguous = seqs.every((seq, index) => seq === index);
const afterRestart = events.filter((event) => event.ts >= killTs);

results.push(
  `session events            -> ${events.length} (seq 0..${seqs.at(-1) ?? "-"}) gap-free=${contiguous}`,
  `events after restart      -> ${afterRestart.length} (${[...new Set(afterRestart.map((e) => e.type))].join(", ")})`,
  `duplicate seqs            -> ${seqs.length - new Set(seqs).size}`,
);

check(events.length > 0, "no events persisted");
check(contiguous, `sequence is not gap-free: ${JSON.stringify(seqs)}`);
check(new Set(seqs).size === seqs.length, "duplicate seq values persisted");
check(events.length > (beforeKill?.nextSeq ?? 0), "no events captured after the restart");
check(afterRestart.length > 0, "no post-restart events reached the server");
check(detail.json?.nextSeq === events.length, "server nextSeq does not match stored events");

console.log("\n=== P1.1 checks ===");
for (const line of results) console.log(line);

if (problems.length > 0) {
  console.error("\nFAILURES:");
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}

console.log("\nP1.1 GATE PASSED");
