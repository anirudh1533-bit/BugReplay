/**
 * Runs in the page's own JavaScript world (world: "MAIN"). Content scripts live
 * in an isolated world and cannot see page exceptions or the page's console
 * calls, so this bridge republishes them as a DOM CustomEvent.
 */

declare global {
  interface Window {
    __bugreplayPageBridge?: boolean;
  }
}

type BridgeType = "page-error" | "console-error";

if (!window.__bugreplayPageBridge) {
  window.__bugreplayPageBridge = true;

  const post = (type: BridgeType, data: Record<string, unknown>): void => {
    try {
      window.dispatchEvent(
        new CustomEvent("bugreplay:page-event", {
          detail: { type, ts: Date.now(), data },
        }),
      );
    } catch {
      /* page teardown — ignore */
    }
  };

  window.addEventListener("error", (event) => {
    post("page-error", {
      message: String(event.message ?? "unknown error").slice(0, 500),
      source: event.filename || null,
      line: event.lineno ?? null,
      column: event.colno ?? null,
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason: unknown = event.reason;
    post("page-error", {
      message: String(reason instanceof Error ? reason.message : reason).slice(0, 500),
      kind: "unhandledrejection",
    });
  });

  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    post("console-error", {
      message: args
        .map((arg) => (arg instanceof Error ? arg.message : String(arg)))
        .join(" ")
        .slice(0, 500),
    });
    originalConsoleError(...args);
  };
}

export {};
