import type {
  CaptureEvent,
  Session,
  UnsupportedReplayStep,
} from "@bugreplay/shared";

/**
 * Deterministic Playwright test generation from a recorded session.
 *
 * Only the actions the recorder actually captured are replayed. Anything the
 * log cannot support (a masked password, a click with no selector, keystrokes
 * with no target) is reported as unsupported rather than silently dropped.
 * The generated test makes no assertion about expected behavior.
 */

export interface GeneratedReplayStep {
  /** Source event seq, or -1 for the synthetic start-URL navigation. */
  seq: number;
  title: string;
  /** One or more Playwright statements (may span lines). */
  code: string;
}

export interface GeneratedReplay {
  testCode: string;
  steps: GeneratedReplayStep[];
  unsupported: UnsupportedReplayStep[];
}

const ACTION_TYPES = new Set(["navigation", "click", "input", "keypress", "scroll"]);

function text(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function number(data: Record<string, unknown>, key: string): number | null {
  const value = data[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function title(seq: number, label: string): string {
  return seq < 0 ? label : `#${seq} ${label}`;
}

function indent(code: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return code
    .split("\n")
    .map((line) => `${pad}${line}`)
    .join("\n");
}

export function buildPlaywrightTest(
  session: Session,
  events: CaptureEvent[],
): GeneratedReplay {
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const steps: GeneratedReplayStep[] = [];
  const unsupported: UnsupportedReplayStep[] = [];

  const actions = ordered.filter((event) => ACTION_TYPES.has(event.type));
  const firstAction = actions[0];

  if (!firstAction || firstAction.type !== "navigation") {
    if (isHttpUrl(session.url)) {
      steps.push({
        seq: -1,
        title: title(-1, "Open recorded start URL"),
        code: `await page.goto(${JSON.stringify(session.url)}, { waitUntil: "domcontentloaded" });`,
      });
    } else {
      unsupported.push({
        seq: -1,
        title: "Open recorded start URL",
        reason: "the recorded start URL is not an http(s) URL, so Playwright cannot open it",
      });
    }
  }

  let lastKeypressSelector: string | null = null;

  for (let index = 0; index < ordered.length; index += 1) {
    const event = ordered[index];
    if (!event) continue;

    if (event.type === "keypress") {
      const target = text(event.data, "target");
      const keys: string[] = [text(event.data, "key") ?? ""];
      let masked = event.data.masked === true;

      // Collapse the recorded keystroke run into one typing step.
      let cursor = index + 1;
      while (cursor < ordered.length) {
        const next = ordered[cursor];
        if (!next || next.type !== "keypress" || text(next.data, "target") !== target) break;
        keys.push(text(next.data, "key") ?? "");
        masked = masked || next.data.masked === true;
        cursor += 1;
      }
      index = cursor - 1;

      const printable = keys.filter((key) => key.length === 1).join("");
      const label = target
        ? printable && keys.every((key) => key.length === 1)
          ? `Type ${JSON.stringify(printable)} in ${target}`
          : `Press recorded keys in ${target}`
        : "Press recorded keys";

      if (masked) {
        unsupported.push({
          seq: event.seq,
          title: label,
          reason: "the keystrokes went into a masked field, so the recorded value is not available",
        });
        continue;
      }
      if (!target) {
        unsupported.push({
          seq: event.seq,
          title: label,
          reason: "no target element was recorded for these keystrokes",
        });
        continue;
      }

      const selector = JSON.stringify(target);
      const lines: string[] = [];
      let buffer = "";
      for (const key of keys) {
        if (key.length === 1) {
          buffer += key;
          continue;
        }
        if (buffer) {
          lines.push(`await page.locator(${selector}).pressSequentially(${JSON.stringify(buffer)});`);
          buffer = "";
        }
        if (key) lines.push(`await page.locator(${selector}).press(${JSON.stringify(key)});`);
      }
      if (buffer) {
        lines.push(`await page.locator(${selector}).pressSequentially(${JSON.stringify(buffer)});`);
      }

      if (lines.length === 0) {
        unsupported.push({
          seq: event.seq,
          title: label,
          reason: "the recorded keystrokes were empty",
        });
        continue;
      }

      lastKeypressSelector = target;
      steps.push({ seq: event.seq, title: title(event.seq, label), code: lines.join("\n") });
      continue;
    }

    if (event.type === "input") {
      const selector = text(event.data, "selector");
      const label = selector ? `Fill ${selector}` : "Fill recorded field";

      if (lastKeypressSelector !== null && lastKeypressSelector === selector) {
        // The keystroke run already reproduces this typing; the input event is
        // only the field's commit notification.
        lastKeypressSelector = null;
        continue;
      }
      lastKeypressSelector = null;

      if (event.data.masked === true) {
        unsupported.push({
          seq: event.seq,
          title: label,
          reason: "the recorded value was masked, so replay cannot enter the real password",
        });
        continue;
      }
      if (!selector) {
        unsupported.push({
          seq: event.seq,
          title: label,
          reason: "no CSS selector was recorded for this field",
        });
        continue;
      }
      const rawValue = event.data.value;
      const value = typeof rawValue === "string" ? rawValue : null;
      if (value === null) {
        unsupported.push({
          seq: event.seq,
          title: label,
          reason: "no value was recorded for this field",
        });
        continue;
      }

      steps.push({
        seq: event.seq,
        title: title(event.seq, label),
        code: `await page.locator(${JSON.stringify(selector)}).fill(${JSON.stringify(value)});`,
      });
      continue;
    }

    lastKeypressSelector = null;

    if (event.type === "navigation") {
      if (isHttpUrl(event.url)) {
        steps.push({
          seq: event.seq,
          title: title(event.seq, `Open ${event.url}`),
          code: `await page.goto(${JSON.stringify(event.url)}, { waitUntil: "domcontentloaded" });`,
        });
      } else {
        unsupported.push({
          seq: event.seq,
          title: `Open ${event.url}`,
          reason: "the recorded navigation target is not an http(s) URL",
        });
      }
      continue;
    }

    if (event.type === "click") {
      const selector = text(event.data, "selector");
      if (!selector) {
        const label = text(event.data, "text");
        unsupported.push({
          seq: event.seq,
          title: `Click ${label ?? "recorded element"}`,
          reason: "no CSS selector was recorded for this click, so it cannot be replayed reliably",
        });
        continue;
      }
      steps.push({
        seq: event.seq,
        title: title(event.seq, `Click ${selector}`),
        code: `await page.locator(${JSON.stringify(selector)}).click();`,
      });
      continue;
    }

    if (event.type === "scroll") {
      // Collapse a scroll run to its final position.
      const next = ordered[index + 1];
      if (next && next.type === "scroll") continue;
      const x = number(event.data, "x") ?? 0;
      const y = number(event.data, "y") ?? 0;
      steps.push({
        seq: event.seq,
        title: title(event.seq, `Scroll to x=${x}, y=${y}`),
        code: `await page.evaluate(() => window.scrollTo(${x}, ${y}));`,
      });
    }
  }

  const lines: string[] = [];
  lines.push("/**");
  lines.push(" * Generated by BugReplay from a recorded session.");
  lines.push(" *");
  lines.push(" * It replays the recorded user actions only. It makes no claim about");
  lines.push(" * expected behavior and asserts nothing about the application.");
  lines.push(" *");
  lines.push(" * This repo installs the `playwright` package, which exposes the test");
  lines.push(" * runner as `playwright/test`. Use `@playwright/test` if that is what");
  lines.push(" * your project installs.");
  lines.push(" */");
  lines.push('import { test } from "playwright/test";');
  lines.push("");
  lines.push(`test(${JSON.stringify(`BugReplay replay ${session.id}`)}, async ({ page }) => {`);
  lines.push("  page.setDefaultTimeout(5000);");
  lines.push("  const pageErrors: string[] = [];");
  lines.push('  page.on("pageerror", (error) => pageErrors.push(error.message));');
  lines.push("");

  for (const step of steps) {
    lines.push(`  await test.step(${JSON.stringify(step.title)}, async () => {`);
    lines.push(indent(step.code, 4));
    lines.push("  });");
  }

  lines.push("");
  lines.push("  // Evidence, not an assertion: what the page reported while replaying.");
  lines.push(
    '  if (pageErrors.length > 0) console.log(`Page errors during replay: ${pageErrors.join(" | ")}`);',
  );
  lines.push("});");
  lines.push("");

  return { testCode: lines.join("\n"), steps, unsupported };
}
