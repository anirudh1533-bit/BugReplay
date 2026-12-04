import type { CaptureEvent, CaptureEventType } from "@bugreplay/shared";

export const EVENT_LABEL: Record<CaptureEventType, string> = {
  navigation: "Page Navigation",
  click: "User Clicked",
  input: "User Entered Data",
  keypress: "Key Pressed",
  scroll: "Page Scrolled",
  "console-error": "Browser Console Error",
  "page-error": "Page Error",
  "request-failed": "Network Request Failed",
  screenshot: "Screenshot Captured",
};

export const EVENT_BADGE: Record<CaptureEventType, string> = {
  navigation: "bg-sky-500/10 text-sky-300 ring-sky-500/30",
  click: "bg-violet-500/10 text-violet-300 ring-violet-500/30",
  input: "bg-indigo-500/10 text-indigo-300 ring-indigo-500/30",
  keypress: "bg-indigo-500/10 text-indigo-300 ring-indigo-500/30",
  scroll: "bg-slate-500/10 text-slate-300 ring-slate-500/30",
  "console-error": "bg-amber-500/10 text-amber-300 ring-amber-500/30",
  "page-error": "bg-rose-500/10 text-rose-300 ring-rose-500/30",
  "request-failed": "bg-rose-500/10 text-rose-300 ring-rose-500/30",
  screenshot: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
};

export const EVENT_DOT: Record<CaptureEventType, string> = {
  navigation: "bg-sky-400",
  click: "bg-violet-400",
  input: "bg-indigo-400",
  keypress: "bg-indigo-400",
  scroll: "bg-slate-500",
  "console-error": "bg-amber-400",
  "page-error": "bg-rose-400",
  "request-failed": "bg-rose-400",
  screenshot: "bg-emerald-400",
};

function text(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function number(data: Record<string, unknown>, key: string): number | null {
  const value = data[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** One line of detail for an event, derived from its captured payload. */
export function describeEvent(event: CaptureEvent): string {
  const data = event.data ?? {};

  switch (event.type) {
    case "navigation":
      return text(data, "url") ?? event.url;

    case "click": {
      const target = text(data, "selector") ?? text(data, "text") ?? text(data, "tag");
      const label = text(data, "text");
      if (!target) return "click";
      return label && label !== target ? `clicked ${target} — "${label}"` : `clicked ${target}`;
    }

    case "input": {
      const target = text(data, "selector") ?? text(data, "testId") ?? text(data, "tag") ?? "field";
      const value = data.masked === true ? "••••••" : text(data, "value");
      return value ? `typed ${JSON.stringify(value)} into ${target}` : `edited ${target}`;
    }

    case "keypress": {
      const key = text(data, "key") ?? "?";
      const target = text(data, "target");
      return target ? `pressed "${key}" in ${target}` : `pressed "${key}"`;
    }

    case "scroll": {
      const x = number(data, "x");
      const y = number(data, "y");
      if (x === null && y === null) return "scrolled";
      return `scrolled to x=${x ?? 0}, y=${y ?? 0}`;
    }

    case "console-error":
      return text(data, "message") ?? text(data, "text") ?? "console error";

    case "page-error":
      return text(data, "message") ?? text(data, "error") ?? "uncaught page error";

    case "request-failed": {
      const method = text(data, "method") ?? "GET";
      const url = text(data, "url") ?? event.url;
      const status = number(data, "status");
      const reason = text(data, "reason") ?? text(data, "error");
      const suffix = status !== null ? ` (${status})` : reason ? ` (${reason})` : "";
      return `${method} ${url} failed${suffix}`;
    }

    case "screenshot": {
      const reason = text(data, "reason");
      return reason ? `screenshot · ${reason}` : "screenshot";
    }
  }
}
