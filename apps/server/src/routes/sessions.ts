import { existsSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import type { CaptureEventType, ReportResponse, SessionDetailResponse } from "@bugreplay/shared";
import { buildBugReport, renderReportMarkdown } from "../report.js";
import { getLastReplay, ReplayBusyError, runReplay } from "../replayRunner.js";
import {
  appendEventsIdempotent,
  createSession,
  getEvents,
  getScreenshot,
  getScreenshots,
  getSession,
  listSessions,
  nextSeq,
  saveScreenshot,
  SequenceGapError,
  stopSession,
  type EventInput,
} from "../store.js";

const EVENT_TYPES: ReadonlySet<string> = new Set<CaptureEventType>([
  "navigation",
  "click",
  "input",
  "keypress",
  "scroll",
  "console-error",
  "page-error",
  "request-failed",
  "screenshot",
]);

const MAX_BATCH = 100;

type Body = Record<string, unknown>;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, 4000) : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseEvent(raw: unknown): EventInput | null {
  const event = asRecord(raw);
  const type = asString(event.type);
  if (!EVENT_TYPES.has(type)) return null;
  const seq = asNumber(event.seq, -1);
  if (!Number.isInteger(seq) || seq < 0) return null;

  return {
    seq,
    ts: Math.trunc(asNumber(event.ts, Date.now())),
    type: type as CaptureEventType,
    url: asString(event.url),
    data: asRecord(event.data),
  };
}

export const sessionsRoute = new Hono();

sessionsRoute.get("/", (c) => c.json({ sessions: listSessions() }));

sessionsRoute.post("/", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Body;
  const viewport = asRecord(body.viewport);

  const session = createSession({
    url: asString(body.url, "about:blank"),
    title: asString(body.title, "Untitled"),
    viewport: {
      width: asNumber(viewport.width, 0),
      height: asNumber(viewport.height, 0),
    },
    userAgent: asString(body.userAgent),
    startedAt: Math.trunc(asNumber(body.startedAt, Date.now())),
  });

  return c.json({ session, nextSeq: 0 }, 201);
});

sessionsRoute.post("/:id/events", async (c) => {
  const id = c.req.param("id");
  if (!getSession(id)) return c.json({ error: "session-not-found" }, 404);

  const body = (await c.req.json().catch(() => ({}))) as Body;
  const rawEvents = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH) : [];
  if (rawEvents.length === 0) return c.json({ error: "no-events" }, 400);

  const events: EventInput[] = [];
  for (const raw of rawEvents) {
    const parsed = parseEvent(raw);
    if (!parsed) return c.json({ error: "invalid-event" }, 400);
    events.push(parsed);
  }

  const batchId = asString(body.batchId, "").slice(0, 128) || null;

  try {
    const result = appendEventsIdempotent(id, batchId, events);
    return c.json(result);
  } catch (error) {
    if (error instanceof SequenceGapError) {
      return c.json(
        { error: "sequence-gap", expectedSeq: error.expectedSeq, receivedSeq: error.receivedSeq },
        409,
      );
    }
    throw error;
  }
});

sessionsRoute.post("/:id/screenshots", async (c) => {
  const id = c.req.param("id");
  if (!getSession(id)) return c.json({ error: "session-not-found" }, 404);

  const body = (await c.req.json().catch(() => ({}))) as Body;
  // Screenshots bypass the short-field cap: base64 for a viewport is tens of KB.
  const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
  if (dataUrl.length > 12_000_000) return c.json({ error: "image-too-large" }, 413);

  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) return c.json({ error: "invalid-data-url" }, 400);

  const mime = match[1] ?? "image/png";
  const bytes = Buffer.from((match[2] ?? "").replace(/\s/g, ""), "base64");
  if (bytes.byteLength === 0) return c.json({ error: "empty-image" }, 400);

  const saved = saveScreenshot(id, bytes, mime);
  return c.json({ screenshotId: saved.id, bytes: saved.bytes }, 201);
});

sessionsRoute.post("/:id/stop", async (c) => {
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as Body;
  const session = stopSession(id, Math.trunc(asNumber(body.endedAt, Date.now())));
  if (!session) return c.json({ error: "session-not-found" }, 404);
  return c.json({ session, nextSeq: nextSeq(id) });
});

sessionsRoute.get("/:id/screenshots/:screenshotId", (c) => {
  const id = c.req.param("id");
  const screenshot = getScreenshot(id, c.req.param("screenshotId"));
  if (!screenshot) return c.json({ error: "screenshot-not-found" }, 404);
  if (!existsSync(screenshot.path)) return c.json({ error: "screenshot-file-missing" }, 404);

  const bytes = new Uint8Array(readFileSync(screenshot.path));
  return c.body(bytes.buffer, 200, {
    "content-type": screenshot.mime,
    "content-length": String(bytes.byteLength),
    "cache-control": "private, max-age=31536000, immutable",
  });
});

sessionsRoute.get("/:id/report", (c) => {
  const id = c.req.param("id");
  const session = getSession(id);
  if (!session) return c.json({ error: "session-not-found" }, 404);

  const report = buildBugReport({
    session,
    events: getEvents(id),
    screenshots: getScreenshots(id).map((screenshot) => ({
      id: screenshot.id,
      mime: screenshot.mime,
      bytes: screenshot.bytes,
      url: `/api/sessions/${id}/screenshots/${screenshot.id}`,
    })),
  });

  const body: ReportResponse = { report, markdown: renderReportMarkdown(report) };
  return c.json(body);
});

sessionsRoute.get("/:id/replay", (c) => {
  const id = c.req.param("id");
  if (!getSession(id)) return c.json({ error: "session-not-found" }, 404);
  return c.json({ run: getLastReplay(id) });
});

sessionsRoute.post("/:id/replay", async (c) => {
  const id = c.req.param("id");
  if (!getSession(id)) return c.json({ error: "session-not-found" }, 404);

  try {
    const run = await runReplay(id);
    return c.json({ run });
  } catch (error) {
    if (error instanceof ReplayBusyError) return c.json({ error: "replay-in-progress" }, 409);
    throw error;
  }
});

sessionsRoute.get("/:id", (c) => {
  const id = c.req.param("id");
  const session = getSession(id);
  if (!session) return c.json({ error: "session-not-found" }, 404);

  const body: SessionDetailResponse = {
    session,
    nextSeq: nextSeq(id),
    events: getEvents(id),
    screenshots: getScreenshots(id).map((screenshot) => ({
      id: screenshot.id,
      mime: screenshot.mime,
      bytes: screenshot.bytes,
      createdAt: screenshot.createdAt,
      url: `/api/sessions/${id}/screenshots/${screenshot.id}`,
      path: screenshot.path,
    })),
  };

  return c.json(body);
});
