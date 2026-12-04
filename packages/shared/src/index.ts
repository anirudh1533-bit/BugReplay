/**
 * Core BugReplay data model. Kept intentionally small: this is the contract
 * between the recorder extension, the local server and the dashboard.
 */

export type RecorderState = "idle" | "recording" | "stopped";

export type CaptureEventType =
  | "navigation"
  | "click"
  | "input"
  | "keypress"
  | "scroll"
  | "console-error"
  | "page-error"
  | "request-failed"
  | "screenshot";

export interface CaptureEvent {
  id: string;
  sessionId: string;
  /** Monotonic per-session sequence number, starting at 0. */
  seq: number;
  /** Epoch milliseconds on the recorder clock. */
  ts: number;
  type: CaptureEventType;
  url: string;
  /** Type-specific payload. Never contains credentials by design. */
  data: Record<string, unknown>;
}

export interface Session {
  id: string;
  url: string;
  title: string;
  startedAt: number;
  endedAt: number | null;
  viewport: { width: number; height: number };
  userAgent: string;
  state: RecorderState;
}

/** Screenshot metadata returned by the dashboard API. `url` is same-origin. */
export interface ScreenshotMeta {
  id: string;
  mime: string;
  bytes: number;
  createdAt: number;
  url: string;
  /** Absolute on-disk path; local-only API, used by the P1 verification gate. */
  path: string;
}

/** One row in the dashboard session list. */
export interface SessionSummary {
  id: string;
  url: string;
  title: string;
  startedAt: number;
  endedAt: number | null;
  state: RecorderState;
  eventCount: number;
  screenshotCount: number;
}

export interface SessionListResponse {
  sessions: SessionSummary[];
}

export interface SessionDetailResponse {
  session: Session;
  nextSeq: number;
  events: CaptureEvent[];
  screenshots: ScreenshotMeta[];
}

export type ReportSource = "rules" | "ollama";

export interface ReportError {
  seq: number;
  type: "console-error" | "page-error" | "request-failed";
  /** Seconds since the session started, fixed to two decimals. */
  atSeconds: string;
  /** Deterministic one-line description of what was recorded. */
  message: string;
  url: string;
  /** Source location for page errors, when the browser reported one. */
  source: string | null;
}

export interface ReportScreenshot {
  seq: number;
  reason: string | null;
  /** Same-origin API URL, or null when the image was never uploaded. */
  url: string | null;
}

/**
 * Deterministic report produced from the stored event log. There is no clock
 * or randomness in this shape, so the same log always yields the same report.
 */
export interface BugReport {
  sessionId: string;
  title: string;
  severity: "low" | "medium" | "high";
  summary: string;
  environment: Record<string, string>;
  stepsToReproduce: string[];
  observedErrors: ReportError[];
  expected: string;
  actual: string;
  rootCause: string;
  relevantScreenshots: ReportScreenshot[];
  eventCount: number;
  source: ReportSource;
}

export interface ReportResponse {
  report: BugReport;
  markdown: string;
}

export interface ReplayStep {
  /** Source event sequence number, or -1 for the synthetic start-URL step. */
  seq: number;
  title: string;
  status: "passed" | "failed" | "skipped";
  error: string | null;
}

/** A recorded action the generator refused to replay, with the honest reason. */
export interface UnsupportedReplayStep {
  seq: number;
  title: string;
  reason: string;
}

/** One generated-and-executed Playwright replay. */
export interface ReplayRun {
  id: string;
  sessionId: string;
  status: "passed" | "failed" | "error";
  startedAt: number;
  durationMs: number;
  failedStep: { seq: number; title: string } | null;
  error: string | null;
  steps: ReplayStep[];
  unsupported: UnsupportedReplayStep[];
  testCode: string;
  testPath: string;
  output: string;
}

export interface ReplayStateResponse {
  run: ReplayRun | null;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  sqlite: "ok" | "error";
  time: string;
}
