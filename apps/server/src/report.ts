import type {
  BugReport,
  CaptureEvent,
  ReportError,
  ReportScreenshot,
  Session,
} from "@bugreplay/shared";

/**
 * Deterministic bug report generation.
 *
 * Everything here is a pure function of the stored session and its event log:
 * no clock, no randomness, no network, no model. Missing evidence is reported
 * as unknown rather than guessed.
 */

export interface ReportScreenshotInput {
  id: string;
  mime: string;
  bytes: number;
  url: string;
}

export interface ReportInput {
  session: Session;
  events: CaptureEvent[];
  screenshots: ReportScreenshotInput[];
}

const ERROR_TYPES = new Set(["console-error", "page-error", "request-failed"]);

const EXPECTED_UNKNOWN =
  "Unknown — the recording does not establish the expected behavior.";
const ROOT_CAUSE_UNKNOWN =
  "Not determined — the recording shows observed symptoms, but no captured evidence establishes a cause.";

const SEVERITY_LABEL: Record<BugReport["severity"], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

function text(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function number(data: Record<string, unknown>, key: string): number | null {
  const value = data[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function bySeq(events: CaptureEvent[]): CaptureEvent[] {
  return [...events].sort((a, b) => a.seq - b.seq);
}

function pathOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function secondsBetween(ts: number, start: number): string {
  return Math.max(0, (ts - start) / 1000).toFixed(2);
}

function isErrorEvent(event: CaptureEvent): boolean {
  return ERROR_TYPES.has(event.type);
}

/** What the browser recorded, in one deterministic line. */
function describeError(event: CaptureEvent): string {
  const data = event.data ?? {};

  if (event.type === "page-error") return text(data, "message") ?? "Uncaught page error";
  if (event.type === "console-error") return text(data, "message") ?? "Console error";

  const method = text(data, "method") ?? "GET";
  const url = text(data, "url") ?? event.url;
  const status = number(data, "status");
  const reason = text(data, "error") ?? text(data, "reason");
  const suffix = status !== null ? ` (HTTP ${status})` : reason ? ` (${reason})` : "";
  return `${method} ${url} failed${suffix}`;
}

const ERROR_LABEL: Record<ReportError["type"], string> = {
  "page-error": "Page error",
  "console-error": "Console error",
  "request-failed": "Failed request",
};

function toReportError(event: CaptureEvent, startedAt: number): ReportError {
  const data = event.data ?? {};
  const line = number(data, "line");
  const column = number(data, "column");
  const source = text(data, "source");

  return {
    seq: event.seq,
    type: event.type as ReportError["type"],
    atSeconds: secondsBetween(event.ts, startedAt),
    message: describeError(event),
    url: event.url,
    source:
      event.type === "page-error" && source
        ? `${source}${line !== null ? `:${line}${column !== null ? `:${column}` : ""}` : ""}`
        : null,
  };
}

function firstPageError(events: CaptureEvent[]): CaptureEvent | null {
  return events.find((event) => event.type === "page-error") ?? null;
}

function titleFor(session: Session, events: CaptureEvent[]): string {
  const pageError = firstPageError(events);
  if (pageError) {
    const message = describeError(pageError).replace(/^Uncaught\s+/, "");
    return `${message} on ${pathOf(pageError.url)}`;
  }

  const failedRequest = events.find((event) => event.type === "request-failed");
  if (failedRequest) return `Failed request: ${describeError(failedRequest)}`;

  const consoleError = events.find((event) => event.type === "console-error");
  if (consoleError) return `Console error: ${describeError(consoleError)}`;

  return `Recorded session: ${session.title || "Untitled"}`;
}

function severityFor(events: CaptureEvent[]): BugReport["severity"] {
  if (events.some((event) => event.type === "page-error" || event.type === "request-failed")) {
    return "high";
  }
  if (events.some((event) => event.type === "console-error")) return "medium";
  return "low";
}

function summaryFor(
  session: Session,
  events: CaptureEvent[],
  errors: CaptureEvent[],
  durationSeconds: string,
): string {
  const intro = `Recorded ${plural(events.length, "event")} over ${durationSeconds} seconds on ${session.url}.`;
  if (errors.length === 0) {
    return `${intro} No console errors, page errors, or failed requests were captured.`;
  }

  const counts = [
    { count: errors.filter((event) => event.type === "page-error").length, label: "page error" },
    { count: errors.filter((event) => event.type === "console-error").length, label: "console error" },
    {
      count: errors.filter((event) => event.type === "request-failed").length,
      label: "failed request",
    },
  ]
    .filter((entry) => entry.count > 0)
    .map((entry) => plural(entry.count, entry.label))
    .join(", ");

  return `${intro} ${plural(errors.length, "error event")} captured: ${counts}.`;
}

function environmentFor(session: Session): Record<string, string> {
  return {
    Application: session.title || "Untitled",
    URL: session.url,
    Viewport: `${session.viewport.width}×${session.viewport.height}`,
    "Recorded at": new Date(session.startedAt).toISOString(),
    "User agent": session.userAgent || "unknown",
    "Session ID": session.id,
  };
}

function clickStep(event: CaptureEvent): string {
  const selector = text(event.data, "selector") ?? "element";
  const label = text(event.data, "text");
  return label ? `Click ${selector} (${label})` : `Click ${selector}`;
}

function buildSteps(events: CaptureEvent[]): string[] {
  const steps: string[] = [];
  let keypressTarget: string | null = null;
  let lastInput: { selector: string | null; value: string | null } | null = null;

  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event) continue;

    if (event.type === "keypress") {
      const target = text(event.data, "target");
      const keys = [text(event.data, "key") ?? ""];
      let cursor = index + 1;
      while (cursor < events.length) {
        const next = events[cursor];
        if (!next || next.type !== "keypress" || text(next.data, "target") !== target) break;
        keys.push(text(next.data, "key") ?? "");
        cursor += 1;
      }
      index = cursor - 1;
      keypressTarget = target;
      lastInput = null;

      const printable = keys.every((key) => key.length === 1);
      const where = target ?? "the page";
      steps.push(
        printable
          ? `Type ${JSON.stringify(keys.join(""))} in ${where}`
          : `Press ${keys.map((key) => JSON.stringify(key)).join(", ")} in ${where}`,
      );
      continue;
    }

    if (event.type === "input") {
      const selector = text(event.data, "selector");
      const value = event.data.masked === true ? "••••••" : text(event.data, "value");

      // The keypress run already describes this typing; the trailing input
      // event is the field's commit notification.
      if (keypressTarget !== null && keypressTarget === selector) {
        keypressTarget = null;
        continue;
      }
      if (lastInput && lastInput.selector === selector && lastInput.value === value) continue;

      lastInput = { selector, value };
      keypressTarget = null;
      steps.push(
        value ? `Enter ${JSON.stringify(value)} in ${selector ?? "field"}` : `Focus ${selector ?? "field"}`,
      );
      continue;
    }

    keypressTarget = null;
    lastInput = null;

    if (event.type === "navigation") {
      steps.push(`Open ${event.url}`);
      continue;
    }

    if (event.type === "click") {
      steps.push(clickStep(event));
      continue;
    }

    if (event.type === "scroll") {
      // Collapse a scroll run into its final position.
      const next = events[index + 1];
      if (next && next.type === "scroll") continue;
      const x = number(event.data, "x") ?? 0;
      const y = number(event.data, "y") ?? 0;
      steps.push(`Scroll to x=${x}, y=${y}`);
    }
  }

  return steps;
}

function lastActionBefore(events: CaptureEvent[], target: CaptureEvent): CaptureEvent | null {
  const actions = events.filter(
    (event) =>
      event.seq < target.seq &&
      (event.type === "navigation" ||
        event.type === "click" ||
        event.type === "input" ||
        event.type === "keypress" ||
        event.type === "scroll"),
  );
  return actions.at(-1) ?? null;
}

function triggerPhrase(event: CaptureEvent | null): string {
  if (!event) return "the start of the recording";

  if (event.type === "click") return `clicking ${text(event.data, "selector") ?? "the page"}`;
  if (event.type === "input") return `typing in ${text(event.data, "selector") ?? "a field"}`;
  if (event.type === "keypress") return `typing in ${text(event.data, "target") ?? "a field"}`;
  if (event.type === "navigation") return `opening ${event.url}`;
  return "scrolling";
}

function actualFor(events: CaptureEvent[], errors: CaptureEvent[]): string {
  const first = firstPageError(events) ?? errors[0];
  if (!first) {
    return "The captured timeline shows no console errors, page errors, or failed requests.";
  }

  const trigger = lastActionBefore(events, first);
  let symptom: string;
  if (first.type === "page-error") {
    symptom = `an uncaught page error was recorded: ${JSON.stringify(describeError(first))}`;
  } else if (first.type === "console-error") {
    symptom = `the page logged a console error: ${JSON.stringify(describeError(first))}`;
  } else {
    symptom = `a request failed: ${JSON.stringify(describeError(first))}`;
  }

  const sentences = [`After ${triggerPhrase(trigger)}, ${symptom}.`];
  if (errors.length > 1) {
    sentences.push(
      `${plural(errors.length - 1, "further error event")} were also captured in this session.`,
    );
  }
  return sentences.join(" ");
}

function screenshotsFor(events: CaptureEvent[], screenshots: ReportScreenshotInput[]): ReportScreenshot[] {
  const urls = new Map(screenshots.map((screenshot) => [screenshot.id, screenshot.url]));

  return events
    .filter((event) => event.type === "screenshot")
    .map((event) => {
      const id = text(event.data, "screenshotId");
      return {
        seq: event.seq,
        reason: text(event.data, "reason"),
        url: id ? (urls.get(id) ?? null) : null,
      };
    });
}

export function buildBugReport(input: ReportInput): BugReport {
  const { session, screenshots } = input;
  const events = bySeq(input.events);
  const errors = events.filter(isErrorEvent);
  const endedAt = session.endedAt ?? events.at(-1)?.ts ?? session.startedAt;
  const durationSeconds = Math.max(0, (endedAt - session.startedAt) / 1000).toFixed(1);

  return {
    sessionId: session.id,
    title: titleFor(session, events),
    severity: severityFor(events),
    summary: summaryFor(session, events, errors, durationSeconds),
    environment: environmentFor(session),
    stepsToReproduce: buildSteps(events),
    observedErrors: errors.map((event) => toReportError(event, session.startedAt)),
    expected: EXPECTED_UNKNOWN,
    actual: actualFor(events, errors),
    rootCause:
      errors.length === 0
        ? "Not applicable — no error was recorded in this session."
        : ROOT_CAUSE_UNKNOWN,
    relevantScreenshots: screenshotsFor(events, screenshots),
    eventCount: events.length,
    source: "rules",
  };
}

export function renderReportMarkdown(report: BugReport): string {
  const lines: string[] = [];

  lines.push(`# ${report.title}`, "");
  lines.push(`- **Severity:** ${SEVERITY_LABEL[report.severity]}`);
  lines.push(`- **Session:** ${report.sessionId}`);
  lines.push("- **Source:** deterministic rules (no AI, no network)", "");

  lines.push("## Summary", "", report.summary, "");

  lines.push("## Environment", "");
  for (const [key, value] of Object.entries(report.environment)) {
    lines.push(`- **${key}:** ${value}`);
  }
  lines.push("");

  lines.push("## Steps to reproduce", "");
  if (report.stepsToReproduce.length === 0) {
    lines.push("No user actions were captured.");
  } else {
    report.stepsToReproduce.forEach((step, index) => lines.push(`${index + 1}. ${step}`));
  }
  lines.push("");

  lines.push("## Observed errors", "");
  if (report.observedErrors.length === 0) {
    lines.push("No console errors, page errors, or failed requests were captured.");
  } else {
    report.observedErrors.forEach((error, index) => {
      lines.push(
        `${index + 1}. **${ERROR_LABEL[error.type]}** at event #${error.seq} (+${error.atSeconds}s): ${error.message}`,
      );
      if (error.source) lines.push(`   - Source: ${error.source}`);
    });
  }
  lines.push("");

  lines.push("## Expected behavior", "", report.expected, "");
  lines.push("## Actual behavior", "", report.actual, "");
  lines.push("## Root cause", "", report.rootCause, "");

  lines.push("## Relevant screenshots", "");
  if (report.relevantScreenshots.length === 0) {
    lines.push("No screenshots were captured.");
  } else {
    report.relevantScreenshots.forEach((screenshot, index) => {
      const reason = screenshot.reason ? ` (reason: ${screenshot.reason})` : "";
      lines.push(`${index + 1}. Screenshot at event #${screenshot.seq}${reason}`);
      if (screenshot.url) {
        lines.push(`   ![Screenshot at event #${screenshot.seq}](${screenshot.url})`);
      } else {
        lines.push("   - Image missing: the screenshot was never uploaded.");
      }
    });
  }
  lines.push("");

  lines.push("---", "");
  lines.push(
    `_Generated by BugReplay from the recorded event log (${report.eventCount} events)._`,
  );

  return `${lines.join("\n")}\n`;
}
