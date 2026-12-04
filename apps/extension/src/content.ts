import { describeElement } from "./selector";

declare global {
  interface Window {
    __bugreplayContentLoaded?: boolean;
  }
}

type EventType =
  | "click"
  | "input"
  | "keypress"
  | "scroll"
  | "console-error"
  | "page-error";

interface OutgoingEvent {
  type: EventType;
  ts: number;
  url: string;
  data: Record<string, unknown>;
}

function send(type: EventType, data: Record<string, unknown>): void {
  const event: OutgoingEvent = {
    type,
    ts: Date.now(),
    url: location.href,
    data,
  };
  try {
    void chrome.runtime.sendMessage({ type: "bugreplay:event", event }).catch(() => {});
  } catch {
    /* extension context gone (reload/uninstall) — ignore */
  }
}

function maskValue(element: Element, value: string): string {
  const type = element.getAttribute("type")?.toLowerCase();
  if (type === "password") return "••••••";
  return value.slice(0, 200);
}

if (!window.__bugreplayContentLoaded) {
  window.__bugreplayContentLoaded = true;
  document.documentElement.dataset.bugreplayContent = "ready";

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const interactive =
        target.closest(
          "button, a, input, select, textarea, label, [data-testid], [role=button], [role=link]",
        ) ?? target;
      const description = describeElement(interactive);
      send("click", {
        ...description,
        x: Math.round(event.clientX),
        y: Math.round(event.clientY),
      });
    },
    true,
  );

  let inputTimer: number | undefined;
  document.addEventListener(
    "input",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      const element = target;
      window.clearTimeout(inputTimer);
      inputTimer = window.setTimeout(() => {
        send("input", {
          ...describeElement(element),
          value: maskValue(element, element.value),
          masked: element.getAttribute("type") === "password",
        });
      }, 250);
    },
    true,
  );

  document.addEventListener(
    "change",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      send("input", {
        ...describeElement(target),
        value: maskValue(target, target.value),
        masked: target.getAttribute("type") === "password",
        committed: true,
      });
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key.length > 1 && event.key !== "Enter" && event.key !== "Tab") return;
      const target = event.target instanceof Element ? event.target : null;
      send("keypress", {
        key: event.key,
        target: target ? describeElement(target).selector : null,
        masked: target?.getAttribute("type") === "password",
      });
    },
    true,
  );

  let scrollTimer: number | undefined;
  window.addEventListener(
    "scroll",
    () => {
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        send("scroll", {
          x: Math.round(window.scrollX),
          y: Math.round(window.scrollY),
        });
      }, 200);
    },
    { passive: true },
  );

  // Page-world errors and console output arrive through the MAIN-world bridge.
  window.addEventListener("bugreplay:page-event", (event) => {
    const detail = (event as CustomEvent<{ type?: string; data?: Record<string, unknown> }>)
      .detail;
    if (!detail || (detail.type !== "page-error" && detail.type !== "console-error")) return;
    send(detail.type, detail.data ?? {});
  });
}

export {};
