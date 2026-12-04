/**
 * P2 gate: verify the dashboard session list + timeline against the real
 * SQLite database and the running dev launcher (127.0.0.1:5173).
 *
 *   node scripts/verify-p2.mjs
 */
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";

const BASE = process.env.BUGREPLAY_WEB ?? "http://127.0.0.1:5173";
const db = new DatabaseSync(resolve("apps/server/data/bugreplay.db"));

const failures = [];
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(name);
}

const sessions = db
  .prepare(
    `SELECT s.id,
            (SELECT COUNT(*) FROM events e WHERE e.session_id = s.id) AS events,
            (SELECT COUNT(*) FROM screenshots sc WHERE sc.session_id = s.id) AS shots
       FROM sessions s
      ORDER BY s.started_at DESC`,
  )
  .all();

const target = [...sessions].sort((a, b) => b.events - a.events || b.shots - a.shots)[0];
if (!target) {
  console.error("FAIL  no recorded sessions in the database — record one with the extension first");
  process.exit(1);
}

const expectedSeqs = db
  .prepare("SELECT seq FROM events WHERE session_id = ? ORDER BY seq ASC")
  .all(target.id)
  .map((row) => row.seq);

const shotRows = db
  .prepare("SELECT data FROM events WHERE session_id = ? AND type = 'screenshot'")
  .all(target.id);
// Screenshots are content-addressed and deduplicated, so per-session ownership
// lives in session_screenshots, not in screenshots.session_id.
const expectedShots = shotRows.filter((row) => {
  const id = JSON.parse(row.data).screenshotId;
  return Boolean(
    id &&
      db
        .prepare("SELECT 1 FROM session_screenshots WHERE screenshot_id = ? AND session_id = ?")
        .get(id, target.id),
  );
}).length;

const emptySession = db
  .prepare(
    `SELECT s.id FROM sessions s
      WHERE (SELECT COUNT(*) FROM events e WHERE e.session_id = s.id) = 0
      ORDER BY s.started_at DESC LIMIT 1`,
  )
  .get();

// A screenshot event whose image was never uploaded exercises the missing-image state.
let missingShotSession = null;
for (const row of db.prepare("SELECT session_id, data FROM events WHERE type = 'screenshot'").all()) {
  const id = JSON.parse(row.data).screenshotId;
  const found = id
    ? db
        .prepare("SELECT 1 FROM session_screenshots WHERE screenshot_id = ? AND session_id = ?")
        .get(id, row.session_id)
    : null;
  if (!found) {
    missingShotSession = row.session_id;
    break;
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

const consoleErrors = [];
const pageErrors = [];
const shotResponses = [];
page.on("console", (message) => {
  if (message.type() === "error") {
    consoleErrors.push({ text: message.text(), url: message.location().url });
  }
});
page.on("pageerror", (error) => pageErrors.push(String(error)));
page.on("response", (response) => {
  if (response.url().includes("/screenshots/")) {
    shotResponses.push({ url: response.url(), status: response.status() });
  }
});

try {
  await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-session-id]");
  const listed = await page.locator("[data-session-id]").count();
  check(
    "session list loads",
    listed === sessions.length,
    `${listed} rows rendered, ${sessions.length} in SQLite`,
  );

  const firstRow = page.locator("[data-session-id]").first();
  const firstText = await firstRow.innerText();
  const newest = sessions[0];
  check("session row shows id, start time, duration and status", firstText.includes(newest.id.slice(0, 8)) && /started/i.test(firstText) && /duration/i.test(firstText) && /events/i.test(firstText) && /(recording|stopped|idle)/i.test(firstText));

  await page.goto(`${BASE}/dashboard#${target.id}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-seq]");

  const renderedSeqs = await page.$$eval("[data-seq]", (nodes) =>
    nodes.map((node) => Number(node.dataset.seq)),
  );
  const ordered = renderedSeqs.every((seq, index) => index === 0 || seq > renderedSeqs[index - 1]);
  check(
    "timeline matches SQLite sequence order",
    ordered && JSON.stringify(renderedSeqs) === JSON.stringify(expectedSeqs),
    `${renderedSeqs.length} rows, seq ${renderedSeqs[0]}..${renderedSeqs.at(-1)}; DB ${expectedSeqs.length} events`,
  );

  const images = page.locator("img[data-shot]");
  const renderedShots = await images.count();
  for (let index = 0; index < renderedShots; index += 1) {
    const image = images.nth(index);
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(
      (element) => element instanceof HTMLImageElement && element.complete,
      await image.elementHandle(),
      { timeout: 10_000 },
    );
  }
  const loaded = await page.$$eval("img[data-shot]", (nodes) =>
    nodes.map((node) => ({ width: node.naturalWidth, height: node.naturalHeight })),
  );
  check(
    "screenshots render inline",
    renderedShots === expectedShots &&
      loaded.length === expectedShots &&
      loaded.every((shot) => shot.width > 0 && shot.height > 0),
    `${renderedShots} images for ${expectedShots} screenshot events; sizes ${loaded
      .map((shot) => `${shot.width}x${shot.height}`)
      .join(", ")}`,
  );
  check(
    "screenshot requests return 200",
    shotResponses.length > 0 && shotResponses.every((response) => response.status === 200),
    `${shotResponses.length} responses: ${[...new Set(shotResponses.map((r) => r.status))].join(", ")}`,
  );

  if (missingShotSession) {
    await page.goto(`${BASE}/dashboard#${missingShotSession}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-seq]");
    const missing = await page.getByText("Screenshot missing from this session").count();
    check("missing screenshot state", missing > 0, `${missing} placeholder(s)`);
  } else {
    check("missing screenshot state", false, "no session with an unuploaded screenshot to exercise");
  }

  if (emptySession) {
    await page.goto(`${BASE}/dashboard#${emptySession.id}`, { waitUntil: "domcontentloaded" });
    await page.getByText("No events captured").waitFor({ timeout: 10_000 });
    check("empty timeline state", true, `session ${emptySession.id.slice(0, 8)}`);
  } else {
    check("empty timeline state", false, "no zero-event session in the database");
  }

  await page.goto(`${BASE}/dashboard#does-not-exist`, { waitUntil: "domcontentloaded" });
  await page.getByText("Session not found").waitFor({ timeout: 10_000 });
  check("missing session state", true, "404 handled in the dashboard");

  // The missing-session probe asks for a session that cannot exist, so the
  // browser logs that one 404 itself. Everything else must be clean.
  const unexpected = consoleErrors.filter((entry) => !entry.url.includes("does-not-exist"));
  check(
    "no browser console errors",
    unexpected.length === 0 && pageErrors.length === 0,
    unexpected.length + pageErrors.length === 0
      ? `${consoleErrors.length} expected 404 probe error, 0 unexpected`
      : `${unexpected.length} unexpected console, ${pageErrors.length} page: ${[
          ...unexpected.map((entry) => `${entry.text} @ ${entry.url}`),
          ...pageErrors,
        ].join(" | ")}`,
  );
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.error(`\nP2 GATE FAILED: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\nP2 GATE PASSED");
