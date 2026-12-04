import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CaptureEventType, Session, SessionSummary } from "@bugreplay/shared";

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const dataDir = resolve(serverRoot, "data");
export const screenshotsDir = resolve(dataDir, "screenshots");

mkdirSync(screenshotsDir, { recursive: true });

export const dbPath = resolve(dataDir, "bugreplay.db");
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id              TEXT PRIMARY KEY,
    url             TEXT NOT NULL,
    title           TEXT NOT NULL,
    started_at      INTEGER NOT NULL,
    ended_at        INTEGER,
    viewport_width  INTEGER NOT NULL,
    viewport_height INTEGER NOT NULL,
    user_agent      TEXT NOT NULL,
    state           TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    id         TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    seq        INTEGER NOT NULL,
    ts         INTEGER NOT NULL,
    type       TEXT NOT NULL,
    url        TEXT NOT NULL,
    data       TEXT NOT NULL,
    UNIQUE (session_id, seq)
  );
  CREATE INDEX IF NOT EXISTS idx_events_session_seq ON events (session_id, seq);
  CREATE TABLE IF NOT EXISTS screenshots (
    id         TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    path       TEXT NOT NULL,
    mime       TEXT NOT NULL,
    bytes      INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_screenshots_session ON screenshots (session_id);
  -- Screenshot files are content-addressed, so the same bytes can belong to
  -- several recordings. This link table is what makes a session own its shots.
  CREATE TABLE IF NOT EXISTS session_screenshots (
    session_id    TEXT NOT NULL,
    screenshot_id TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    PRIMARY KEY (session_id, screenshot_id)
  );
  CREATE TABLE IF NOT EXISTS ingest_batches (
    id         TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    first_seq  INTEGER NOT NULL,
    last_seq   INTEGER NOT NULL,
    accepted   INTEGER NOT NULL,
    next_seq   INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

// Backfill links for databases created before session_screenshots existed.
db.exec(`
  INSERT OR IGNORE INTO session_screenshots (session_id, screenshot_id, created_at)
  SELECT session_id, id, created_at FROM screenshots;
`);

export interface EventInput {
  seq: number;
  ts: number;
  type: CaptureEventType;
  url: string;
  data: Record<string, unknown>;
}

export interface StoredEvent extends EventInput {
  id: string;
  sessionId: string;
}

export class SequenceGapError extends Error {
  constructor(readonly expectedSeq: number, readonly receivedSeq: number) {
    super(`sequence gap: expected ${expectedSeq}, got ${receivedSeq}`);
    this.name = "SequenceGapError";
  }
}

interface SessionRow {
  id: string;
  url: string;
  title: string;
  started_at: number;
  ended_at: number | null;
  viewport_width: number;
  viewport_height: number;
  user_agent: string;
  state: string;
}

interface EventRow {
  id: string;
  session_id: string;
  seq: number;
  ts: number;
  type: string;
  url: string;
  data: string;
}

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    viewport: { width: row.viewport_width, height: row.viewport_height },
    userAgent: row.user_agent,
    state: row.state as Session["state"],
  };
}

function toEvent(row: EventRow): StoredEvent {
  return {
    id: row.id,
    sessionId: row.session_id,
    seq: row.seq,
    ts: row.ts,
    type: row.type as CaptureEventType,
    url: row.url,
    data: JSON.parse(row.data) as Record<string, unknown>,
  };
}

export interface NewSessionInput {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  userAgent: string;
  startedAt: number;
}

export function createSession(input: NewSessionInput): Session {
  const id = crypto.randomUUID();
  const startedAt = Number.isFinite(input.startedAt) ? input.startedAt : Date.now();

  db.prepare(
    `INSERT INTO sessions
       (id, url, title, started_at, ended_at, viewport_width, viewport_height, user_agent, state)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'recording')`,
  ).run(
    id,
    input.url,
    input.title,
    startedAt,
    Math.max(0, Math.trunc(input.viewport.width)),
    Math.max(0, Math.trunc(input.viewport.height)),
    input.userAgent,
  );

  const session = getSession(id);
  if (!session) throw new Error("session insert failed");
  return session;
}

export function getSession(id: string): Session | null {
  const row = db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as
    | SessionRow
    | undefined;
  return row ? toSession(row) : null;
}

interface SessionSummaryRow extends SessionRow {
  event_count: number;
  screenshot_count: number;
}

/** Newest first, with the counts the dashboard list needs. */
export function listSessions(): SessionSummary[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.url, s.title, s.started_at, s.ended_at, s.viewport_width,
              s.viewport_height, s.user_agent, s.state,
              (SELECT COUNT(*) FROM events e WHERE e.session_id = s.id) AS event_count,
              (SELECT COUNT(*) FROM screenshots sc WHERE sc.session_id = s.id) AS screenshot_count
         FROM sessions s
        ORDER BY s.started_at DESC`,
    )
    .all() as unknown as SessionSummaryRow[];

  return rows.map((row) => ({
    id: row.id,
    url: row.url,
    title: row.title,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    state: row.state as SessionSummary["state"],
    eventCount: row.event_count,
    screenshotCount: row.screenshot_count,
  }));
}

export function nextSeq(sessionId: string): number {
  const row = db
    .prepare("SELECT COALESCE(MAX(seq) + 1, 0) AS next FROM events WHERE session_id = ?")
    .get(sessionId) as { next: number } | undefined;
  return row?.next ?? 0;
}

export function appendEvents(
  sessionId: string,
  events: EventInput[],
): { accepted: number; nextSeq: number } {
  if (events.length === 0) return { accepted: 0, nextSeq: nextSeq(sessionId) };

  const expected = nextSeq(sessionId);
  let cursor = expected;
  for (const event of events) {
    if (event.seq !== cursor) throw new SequenceGapError(cursor, event.seq);
    cursor += 1;
  }

  const insert = db.prepare(
    `INSERT INTO events (id, session_id, seq, ts, type, url, data)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  db.exec("BEGIN");
  try {
    for (const event of events) {
      insert.run(
        crypto.randomUUID(),
        sessionId,
        event.seq,
        event.ts,
        event.type,
        event.url,
        JSON.stringify(event.data ?? {}),
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { accepted: events.length, nextSeq: cursor };
}

export function stopSession(id: string, endedAt: number): Session | null {
  db.prepare("UPDATE sessions SET state = 'stopped', ended_at = ? WHERE id = ?").run(
    endedAt,
    id,
  );
  return getSession(id);
}

export function saveScreenshot(
  sessionId: string,
  bytes: Buffer,
  mime: string,
): { id: string; bytes: number; path: string } {
  const id = createHash("sha256").update(bytes).digest("hex");
  const ext = mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
  const filePath = resolve(screenshotsDir, `${id}.${ext}`);
  writeFileSync(filePath, bytes);
  const createdAt = Date.now();
  db.prepare(
    `INSERT OR IGNORE INTO screenshots (id, session_id, path, mime, bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, sessionId, filePath, mime, bytes.byteLength, createdAt);
  db.prepare(
    `INSERT OR IGNORE INTO session_screenshots (session_id, screenshot_id, created_at)
     VALUES (?, ?, ?)`,
  ).run(sessionId, id, createdAt);
  return { id, bytes: bytes.byteLength, path: filePath };
}

export interface BatchRecord {
  id: string;
  sessionId: string;
  firstSeq: number;
  lastSeq: number;
  accepted: number;
  nextSeq: number;
}

export function getBatch(batchId: string): BatchRecord | null {
  const row = db
    .prepare(
      `SELECT id, session_id, first_seq, last_seq, accepted, next_seq
         FROM ingest_batches WHERE id = ?`,
    )
    .get(batchId) as
    | {
        id: string;
        session_id: string;
        first_seq: number;
        last_seq: number;
        accepted: number;
        next_seq: number;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.session_id,
    firstSeq: row.first_seq,
    lastSeq: row.last_seq,
    accepted: row.accepted,
    nextSeq: row.next_seq,
  };
}

export interface BatchResult {
  accepted: number;
  duplicates: number;
  nextSeq: number;
  replay: boolean;
}

/**
 * Idempotent ingestion. A retried batch (same batchId) returns the original
 * acknowledgement without touching the log, and a batch that partially landed
 * before a crash only inserts the events that are still missing.
 */
export function appendEventsIdempotent(
  sessionId: string,
  batchId: string | null,
  events: EventInput[],
): BatchResult {
  // Batch ids are client-generated UUIDs, but scope them to the session so a
  // reused id can never replay another recording's acknowledgement.
  const rowId = batchId ? `${sessionId}:${batchId}` : null;

  if (rowId) {
    const previous = getBatch(rowId);
    if (previous) {
      return {
        accepted: 0,
        duplicates: events.length,
        nextSeq: previous.nextSeq,
        replay: true,
      };
    }
  }

  const expected = nextSeq(sessionId);
  const presentRows = db
    .prepare("SELECT seq FROM events WHERE session_id = ?")
    .all(sessionId) as unknown as Array<{ seq: number }>;
  const present = new Set(presentRows.map((row) => row.seq));

  const fresh: EventInput[] = [];
  let duplicates = 0;
  for (const event of events) {
    if (present.has(event.seq)) {
      duplicates += 1;
      continue;
    }
    fresh.push(event);
  }

  let cursor = expected;
  for (const event of fresh) {
    if (event.seq !== cursor) throw new SequenceGapError(cursor, event.seq);
    cursor += 1;
  }

  const insert = db.prepare(
    `INSERT OR IGNORE INTO events (id, session_id, seq, ts, type, url, data)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  db.exec("BEGIN");
  try {
    for (const event of fresh) {
      insert.run(
        crypto.randomUUID(),
        sessionId,
        event.seq,
        event.ts,
        event.type,
        event.url,
        JSON.stringify(event.data ?? {}),
      );
    }

    if (rowId) {
      const first = events[0];
      const last = events[events.length - 1];
      db.prepare(
        `INSERT INTO ingest_batches
           (id, session_id, first_seq, last_seq, accepted, next_seq, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        rowId,
        sessionId,
        first ? first.seq : 0,
        last ? last.seq : 0,
        fresh.length,
        cursor,
        Date.now(),
      );
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { accepted: fresh.length, duplicates, nextSeq: cursor, replay: false };
}

export function getEvents(sessionId: string): StoredEvent[] {  const rows = db
    .prepare("SELECT * FROM events WHERE session_id = ? ORDER BY seq ASC")
    .all(sessionId) as unknown as EventRow[];
  return rows.map(toEvent);
}

export interface StoredScreenshot {
  id: string;
  sessionId: string;
  path: string;
  mime: string;
  bytes: number;
  createdAt: number;
}

interface ScreenshotRow {
  id: string;
  session_id: string;
  path: string;
  mime: string;
  bytes: number;
  created_at: number;
}

function toScreenshot(row: ScreenshotRow): StoredScreenshot {
  return {
    id: row.id,
    sessionId: row.session_id,
    path: row.path,
    mime: row.mime,
    bytes: row.bytes,
    createdAt: row.created_at,
  };
}

export function getScreenshots(sessionId: string): StoredScreenshot[] {
  const rows = db
    .prepare(
      `SELECT s.id, ss.session_id, s.path, s.mime, s.bytes, ss.created_at
         FROM session_screenshots ss
         JOIN screenshots s ON s.id = ss.screenshot_id
        WHERE ss.session_id = ?
        ORDER BY ss.created_at ASC`,
    )
    .all(sessionId) as unknown as ScreenshotRow[];
  return rows.map(toScreenshot);
}

export function getScreenshot(sessionId: string, id: string): StoredScreenshot | null {
  const row = db
    .prepare(
      `SELECT s.id, ss.session_id, s.path, s.mime, s.bytes, ss.created_at
         FROM session_screenshots ss
         JOIN screenshots s ON s.id = ss.screenshot_id
        WHERE ss.session_id = ? AND ss.screenshot_id = ?`,
    )
    .get(sessionId, id) as ScreenshotRow | undefined;
  return row ? toScreenshot(row) : null;
}

export function pingSqlite(): "ok" | "error" {
  try {
    const row = db.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
    return row?.ok === 1 ? "ok" : "error";
  } catch {
    return "error";
  }
}
