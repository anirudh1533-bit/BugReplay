import type { CaptureEventType, Session } from "@bugreplay/shared";
import {
  clearState,
  loadState,
  saveState,
  type PersistedEvent,
  type PersistedState,
} from "./storage";

const API = "http://127.0.0.1:8787";
const BATCH_SIZE = 50;
const BASE_RETRY_MS = 1000;
const MAX_RETRY_MS = 10_000;

interface RecordingState extends PersistedState {
  lastScreenshotError: string | null;
}

interface IncomingEvent {
  type: CaptureEventType;
  ts: number;
  url: string;
  data: Record<string, unknown>;
}

let state: RecordingState | null = null;
let retryDelay = BASE_RETRY_MS;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;
let hydration: Promise<void> | null = null;

function api(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      "x-bugreplay-client": "extension",
      ...(init.headers ?? {}),
    },
  });
}

function setBadge(recording: boolean, tabId?: number): void {
  void chrome.action.setBadgeText({ text: recording ? "REC" : "", tabId });
  if (recording) void chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
}

function scheduleFlush(delay = 400): void {
  if (flushTimer !== undefined) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flush();
  }, delay);
}

function snapshot(): PersistedState | null {
  const current = state;
  if (!current) return null;
  return {
    sessionId: current.sessionId,
    tabId: current.tabId,
    windowId: current.windowId,
    currentUrl: current.currentUrl,
    nextSeq: current.nextSeq,
    startedAt: current.startedAt,
    lastScreenshotAt: current.lastScreenshotAt,
    queue: current.queue,
    inflight: current.inflight,
  };
}

async function persist(): Promise<void> {
  const snap = snapshot();
  if (!snap) {
    await clearState();
    return;
  }
  await saveState(snap);
}

function enqueue(
  type: CaptureEventType,
  url: string,
  data: Record<string, unknown>,
  ts = Date.now(),
): void {
  const current = state;
  if (!current) return;

  const event: PersistedEvent = { seq: current.nextSeq, ts, type, url, data };
  current.nextSeq += 1;
  current.queue.push(event);
  scheduleFlush(current.queue.length >= 10 ? 0 : 400);
}

/** One in-flight batch at a time, so ordering and sequence continuity hold. */
async function flush(): Promise<void> {
  if (flushing) return;

  const current = state;
  if (!current) return;

  flushing = true;
  try {
    if (!current.inflight && current.queue.length > 0) {
      const batch = current.queue.slice(0, BATCH_SIZE);
      current.inflight = { batchId: crypto.randomUUID(), seqs: batch.map((event) => event.seq) };
      await persist();
    }

    const inflight = current.inflight;
    if (!inflight) return;

    const batch = current.queue.filter((event) => inflight.seqs.includes(event.seq));
    if (batch.length !== inflight.seqs.length) {
      current.inflight = null;
      await persist();
      return;
    }

    const response = await api(`/api/sessions/${current.sessionId}/events`, {
      method: "POST",
      body: JSON.stringify({ batchId: inflight.batchId, events: batch }),
    });

    if (!response.ok) throw new Error(`event upload failed (${response.status})`);

    const body = (await response.json()) as { nextSeq?: number };
    const acknowledged = typeof body.nextSeq === "number" ? body.nextSeq : current.nextSeq;

    current.queue = current.queue.filter((event) => event.seq >= acknowledged);
    current.inflight = null;
    retryDelay = BASE_RETRY_MS;
    await persist();

    if (current.queue.length > 0) scheduleFlush(50);
  } catch (error) {
    console.warn("[bugreplay] upload failed, retrying", error);
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
    scheduleFlush(retryDelay);
  } finally {
    flushing = false;
  }
}

async function flushAll(): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await flush();
    if (!state || state.queue.length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

async function captureScreenshot(reason: string): Promise<void> {
  const current = state;
  if (!current) return;

  const now = Date.now();
  if (now - current.lastScreenshotAt < 400) return;
  current.lastScreenshotAt = now;

  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(current.windowId, { format: "png" });
    const response = await api(`/api/sessions/${current.sessionId}/screenshots`, {
      method: "POST",
      body: JSON.stringify({ dataUrl, ts: now }),
    });
    if (!response.ok) throw new Error(`screenshot upload failed (${response.status})`);

    const body = (await response.json()) as { screenshotId?: string };
    if (!body.screenshotId) throw new Error("screenshot response missing id");

    enqueue("screenshot", current.currentUrl, { screenshotId: body.screenshotId, reason }, now);
    await persist();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const active = state;
    if (active) active.lastScreenshotError = message;
    console.warn("[bugreplay] screenshot skipped", message);
  }
}

/**
 * Two injections: `page-bridge.js` into the page's own world so page errors and
 * console errors are observable, then the isolated-world content script.
 */
async function injectRecorders(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      files: ["page-bridge.js"],
      world: "MAIN",
    });
  } catch (error) {
    console.warn("[bugreplay] page bridge injection failed", error);
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      files: ["content.js"],
    });
  } catch (error) {
    console.warn("[bugreplay] content script injection failed", error);
  }
}

/**
 * Restores a recording after the service worker was suspended or restarted.
 * The server is the authority on how much of the queue was already committed.
 */
async function hydrate(): Promise<void> {
  const saved = await loadState().catch(() => null);
  if (!saved) return;

  const restored: RecordingState = { ...saved, lastScreenshotError: null };
  state = restored;

  try {
    const response = await api(`/api/sessions/${saved.sessionId}`);
    if (response.ok) {
      const detail = (await response.json()) as { session: Session; nextSeq: number };

      if (detail.session.state === "stopped") {
        state = null;
        await clearState();
        return;
      }

      const committed = detail.nextSeq;
      restored.nextSeq = Math.max(restored.nextSeq, committed);
      restored.queue = restored.queue.filter((event) => event.seq >= committed);
      if (restored.inflight && restored.inflight.seqs.every((seq) => seq < committed)) {
        restored.inflight = null;
      }
      await persist();
    }
  } catch (error) {
    console.warn("[bugreplay] reconcile failed, keeping local queue", error);
  }

  setBadge(true, restored.tabId);
  void injectRecorders(restored.tabId);
  scheduleFlush(150);
  console.log("[bugreplay] resumed", restored.sessionId, "nextSeq", restored.nextSeq);
}

function ensureHydrated(): Promise<void> {
  if (state) return Promise.resolve();
  if (!hydration) {
    hydration = hydrate().finally(() => {
      hydration = null;
    });
  }
  return hydration;
}

async function startRecording(tabId: number): Promise<Session> {
  await ensureHydrated();
  if (state) throw new Error("already recording");

  // Never resume a stale session from a previous run.
  await clearState();

  const tab = await chrome.tabs.get(tabId);
  if (tab.id === undefined || tab.windowId === undefined) throw new Error("tab unavailable");

  const [probe] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({ width: window.innerWidth, height: window.innerHeight }),
  });
  const viewport = probe?.result ?? { width: 0, height: 0 };

  const response = await api("/api/sessions", {
    method: "POST",
    body: JSON.stringify({
      url: tab.url ?? "about:blank",
      title: tab.title ?? "Untitled",
      viewport,
      userAgent: navigator.userAgent,
      startedAt: Date.now(),
    }),
  });
  if (!response.ok) throw new Error(`session create failed (${response.status})`);

  const body = (await response.json()) as { session: Session };

  state = {
    sessionId: body.session.id,
    tabId: tab.id,
    windowId: tab.windowId,
    currentUrl: tab.url ?? "about:blank",
    nextSeq: 0,
    queue: [],
    inflight: null,
    startedAt: Date.now(),
    lastScreenshotAt: 0,
    lastScreenshotError: null,
  };
  await persist();

  setBadge(true, tab.id);
  await injectRecorders(tab.id);
  await captureScreenshot("session-start");
  console.log("[bugreplay] recording", body.session.id);
  return body.session;
}

async function stopRecording(): Promise<{ sessionId: string | null }> {
  await ensureHydrated();
  const current = state;
  if (!current) return { sessionId: null };

  await flushAll();

  await api(`/api/sessions/${current.sessionId}/stop`, {
    method: "POST",
    body: JSON.stringify({ endedAt: Date.now() }),
  }).catch((error: unknown) => console.error("[bugreplay] stop failed", error));

  setBadge(false, current.tabId);
  const sessionId = current.sessionId;
  state = null;
  await clearState();
  console.log("[bugreplay] stopped", sessionId);
  return { sessionId };
}

async function handleIncoming(
  event: IncomingEvent,
  sender: chrome.runtime.MessageSender,
): Promise<{ ok: boolean; seq?: number; reason?: string }> {
  await ensureHydrated();

  const current = state;
  if (!current || sender.tab?.id !== current.tabId) return { ok: false, reason: "not-recording" };

  current.currentUrl = event.url || current.currentUrl;
  const seq = current.nextSeq;
  enqueue(event.type, event.url, event.data, event.ts);
  // Durable before acknowledging: a suspended worker cannot lose this event.
  await persist();

  if (event.type === "click") void captureScreenshot("click");
  return { ok: true, seq };
}

function controlStatus() {
  if (!state) return null;
  return {
    sessionId: state.sessionId,
    tabId: state.tabId,
    nextSeq: state.nextSeq,
    queued: state.queue.length,
    inflight: state.inflight,
    lastScreenshotError: state.lastScreenshotError,
  };
}

chrome.action.onClicked.addListener((tab) => {
  const clickedTabId = tab.id;
  if (clickedTabId === undefined) return;

  void (async () => {
    await ensureHydrated();

    if (state && state.tabId === clickedTabId) {
      await stopRecording();
      return;
    }
    if (state) {
      console.warn("[bugreplay] a recording is already running");
      return;
    }

    await startRecording(clickedTabId).catch((error: unknown) => {
      console.error("[bugreplay] start failed", error);
      setBadge(false, clickedTabId);
    });
  })();
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  const payload = message as { type?: string; event?: IncomingEvent } | null;
  if (!payload) return false;

  if (payload.type === "bugreplay:event" && payload.event) {
    void handleIncoming(payload.event, sender)
      .then(sendResponse)
      .catch((error: unknown) => sendResponse({ ok: false, reason: String(error) }));
    return true;
  }

  if (payload.type === "bugreplay:status") {
    void ensureHydrated()
      .then(() => sendResponse(controlStatus()))
      .catch(() => sendResponse(null));
    return true;
  }

  if (payload.type === "bugreplay:ping") {
    sendResponse({ type: "bugreplay:pong", version: chrome.runtime.getManifest().version });
    return false;
  }

  return false;
});

chrome.webNavigation.onCommitted.addListener((details) => {
  void (async () => {
    await ensureHydrated();
    const current = state;
    if (!current || details.tabId !== current.tabId || details.frameId !== 0) return;

    current.currentUrl = details.url;
    enqueue("navigation", details.url, {
      transitionType: details.transitionType,
      transitionQualifiers: details.transitionQualifiers,
    });
    await persist();
  })();
});

// Inject once the new document has finished loading, not while it is being replaced.
chrome.webNavigation.onCompleted.addListener((details) => {
  void (async () => {
    await ensureHydrated();
    const current = state;
    if (!current || details.tabId !== current.tabId || details.frameId !== 0) return;
    await injectRecorders(current.tabId);
  })();
});

chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    void (async () => {
      await ensureHydrated();
      const current = state;
      if (!current || details.tabId !== current.tabId) return;

      enqueue("request-failed", details.url, {
        method: details.method,
        error: details.error,
        resourceType: details.type,
      });
      await persist();
    })();
  },
  { urls: ["<all_urls>"], types: ["main_frame", "sub_frame", "xmlhttprequest", "script", "image", "other"] },
);

chrome.runtime.onStartup.addListener(() => {
  void ensureHydrated();
});

chrome.runtime.onInstalled.addListener(() => {
  console.log("[bugreplay] recorder installed");
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    await ensureHydrated();
    if (state?.tabId === tabId) await stopRecording();
  })();
});

/**
 * Automation hook: lets the verification harness drive start/stop from the
 * service worker (the toolbar click is not scriptable).
 */
(globalThis as unknown as { __bugreplayControl?: unknown }).__bugreplayControl = {
  start: (tabId: number) => startRecording(tabId),
  stop: () => stopRecording(),
  status: () => controlStatus(),
};
