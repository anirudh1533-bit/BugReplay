import { existsSync, readFileSync, statSync } from "node:fs";

const token = (() => {
  try {
    return readFileSync(resolve("apps/server/data/api-token"), "utf8").trim();
  } catch {
    return "";
  }
})();
const authHeaders = { "x-bugreplay-client": "dashboard", "x-bugreplay-token": token };
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const API = "http://127.0.0.1:8787";
const FIXTURE = `${API}/fixtures/buggy-form.html`;
const extensionPath = resolve("apps/extension/dist");
const profileDir = resolve(process.env.TEMP ?? "/tmp", "bugreplay-p1-profile");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const check = (condition, message) => {
  if (!condition) problems.push(message);
};

if (!existsSync(resolve(extensionPath, "manifest.json"))) {
  console.error(`FAIL: extension not built at ${extensionPath}`);
  process.exit(1);
}

const health = await fetch(`${API}/health`).then((r) => r.json());
if (!health.ok) {
  console.error("FAIL: server not healthy", health);
  process.exit(1);
}

await rm(profileDir, { recursive: true, force: true });

const context = await chromium.launchPersistentContext(profileDir, {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  viewport: { width: 1100, height: 800 },
});

let [worker] = context.serviceWorkers();
if (!worker) worker = await context.waitForEvent("serviceworker", { timeout: 20000 });
console.log(`service worker: ${worker.url()}`);

const page = await context.newPage();
await page.goto(FIXTURE, { waitUntil: "load" });
await sleep(400);

const tabId = await worker.evaluate(async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.id ?? null;
});
check(typeof tabId === "number", "could not resolve the recorded tab id");

const session = await worker.evaluate((id) => globalThis.__bugreplayControl.start(id), tabId);
console.log(`session started: ${session.id}`);
await sleep(600);

await page.locator("[data-testid=email-input]").fill("demo@example.com");
await page.locator("[data-testid=password-input]").fill("sup3rsecret");
await page.locator("[data-testid=notes-input]").pressSequentially("gift wrap please", {
  delay: 40,
});
await sleep(400);
await page.locator("[data-testid=submit-order]").click();
await sleep(700);

await page.mouse.wheel(0, 700);
await sleep(500);

await page.locator("[data-testid=next-page]").click();
await page.waitForURL(/second\.html/, { timeout: 10000 });
await sleep(700);

await page.locator("[data-testid=confirm]").click();
await sleep(500);

const beforeStop = await worker.evaluate(() => globalThis.__bugreplayControl.status());
console.log("status before stop:", JSON.stringify(beforeStop));

await worker.evaluate(() => globalThis.__bugreplayControl.stop());
await sleep(300);

await context.close();

const url = `${API}/api/sessions/${session.id}`;
const detail = await fetch(url, { headers: authHeaders }).then((r) => r.json());

check(detail.session?.state === "stopped", `session state is ${detail.session?.state}, expected stopped`);
check(detail.session?.endedAt !== null, "session endedAt is null");

const events = detail.events ?? [];
check(events.length > 0, "no events persisted");

const seqs = events.map((e) => e.seq);
const contiguous = seqs.every((seq, index) => seq === index);
check(contiguous, `event seq is not gap-free: ${JSON.stringify(seqs)}`);
check(new Set(seqs).size === seqs.length, "duplicate seq values persisted");

const counts = {};
for (const event of events) counts[event.type] = (counts[event.type] ?? 0) + 1;

for (const required of [
  "click",
  "input",
  "keypress",
  "scroll",
  "navigation",
  "page-error",
  "request-failed",
  "screenshot",
]) {
  check((counts[required] ?? 0) > 0, `missing captured event type: ${required}`);
}

check(
  events.some((e) => e.type === "navigation" && String(e.url).includes("second.html")),
  "no navigation event for the second fixture page",
);
check(
  events.some(
    (e) => e.type === "click" && String(e.data?.selector ?? "").includes("data-testid=\"confirm\""),
  ),
  "click after navigation was not captured",
);

const serialized = JSON.stringify(events);
check(!serialized.includes("sup3rsecret"), "password value leaked into the event log");

const screenshots = detail.screenshots ?? [];
check(screenshots.length > 0, "no screenshots stored");
for (const shot of screenshots) {
  check(existsSync(shot.path), `screenshot file missing: ${shot.path}`);
  if (!existsSync(shot.path)) continue;

  const file = readFileSync(shot.path);
  check(statSync(shot.path).size > 1000, `screenshot too small: ${shot.path}`);
  check(
    file.subarray(-8, -4).toString("ascii") === "IEND",
    `screenshot PNG is truncated (no IEND chunk): ${shot.path}`,
  );
  check(file.byteLength === shot.bytes, `screenshot byte count mismatch for ${shot.path}`);
}

const rerun = await fetch(url, { headers: authHeaders }).then((r) => r.json());
check(
  JSON.stringify(rerun.events.map((e) => e.seq)) === JSON.stringify(seqs),
  "event order changed between reads (not stable)",
);

console.log("\n--- persisted session ---");
console.log(
  JSON.stringify(
    {
      sessionId: detail.session.id,
      state: detail.session.state,
      url: detail.session.url,
      viewport: detail.session.viewport,
      events: events.length,
      seqRange: [seqs[0], seqs.at(-1)],
      counts,
      screenshots: screenshots.length,
      screenshotBytes: screenshots.map((s) => s.bytes),
    },
    null,
    2,
  ),
);

console.log("\n--- first 12 events ---");
for (const event of events.slice(0, 12)) {
  console.log(
    `#${String(event.seq).padStart(2, "0")} ${event.type.padEnd(14)} ${String(
      event.data?.selector ?? event.data?.message ?? event.data?.key ?? event.url,
    ).slice(0, 70)}`,
  );
}

if (problems.length > 0) {
  console.error("\nFAILURES:");
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}

console.log("\nP1 GATE PASSED");
