import { useEffect, useState, type ReactNode } from "react";
import type { BugReport, ReportResponse } from "@bugreplay/shared";
import { apiGet } from "../api";
import { shortId } from "../format";

const SEVERITY_STYLE: Record<BugReport["severity"], string> = {
  high: "bg-rose-500/10 text-rose-300 ring-rose-500/30",
  medium: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
  low: "bg-slate-500/10 text-slate-300 ring-slate-500/30",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{title}</h4>
      {children}
    </section>
  );
}

export default function BugReportPanel({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);

    apiGet<ReportResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/report`)
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  async function copyMarkdown() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.markdown);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  function downloadMarkdown() {
    if (!data) return;
    const blob = new Blob([data.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bugreplay-${shortId(sessionId)}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/40 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-medium uppercase tracking-wider text-slate-300">Bug report</h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyMarkdown}
            disabled={!data}
            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-40"
          >
            {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy Markdown"}
          </button>
          <button
            type="button"
            onClick={downloadMarkdown}
            disabled={!data}
            className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-40"
          >
            Download .md
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Generated deterministically from the recorded event log (no AI).
      </p>

      {error ? (
        <p className="rounded-lg bg-rose-950/60 px-3 py-2 text-sm text-rose-300">
          Could not generate report: {error}
        </p>
      ) : !data ? (
        <p className="text-sm text-slate-500">Generating report…</p>
      ) : (
        <div className="space-y-5">
          <div className="space-y-2">
            <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              What happened?
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1 ${SEVERITY_STYLE[data.report.severity]}`}
              >
                {data.report.severity} severity
              </span>
              <span className="text-[11px] uppercase tracking-wider text-slate-500">
                {data.report.source === "rules" ? "deterministic rules" : data.report.source}
              </span>
            </div>
            <h4 className="text-base font-semibold text-slate-100">{data.report.title}</h4>
            <p className="text-sm text-slate-300">{data.report.summary}</p>
          </div>

          <Section title="Where it happened">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
              {Object.entries(data.report.environment).map(([key, value]) => (
                <div key={key} className="flex gap-2">
                  <dt className="shrink-0 text-slate-500">{key}</dt>
                  <dd className="min-w-0 break-words font-mono text-slate-400">{value}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section title="Reproduction steps">
            {data.report.stepsToReproduce.length === 0 ? (
              <p className="text-sm text-slate-500">No user actions were captured.</p>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">
                {data.report.stepsToReproduce.map((step, index) => (
                  <li key={index} className="break-words">
                    {step}
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section title="Evidence: observed errors">
            {data.report.observedErrors.length === 0 ? (
              <p className="text-sm text-slate-500">
                No console errors, page errors, or failed requests were captured.
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {data.report.observedErrors.map((observed) => (
                  <li key={observed.seq} className="rounded-md bg-slate-900/70 px-3 py-2">
                    <div className="flex flex-wrap items-baseline gap-2 text-[11px] text-slate-500">
                      <span className="uppercase tracking-wider">{observed.type.replace("-", " ")}</span>
                      <span className="font-mono">
                        #{observed.seq} · +{observed.atSeconds}s
                      </span>
                    </div>
                    <p className="mt-1 break-words text-slate-200">{observed.message}</p>
                    {observed.source ? (
                      <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                        {observed.source}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <section className="space-y-2">
            <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              What to investigate
            </h4>
            <p className="text-[11px] text-slate-500">
              Derived from the captured log; expected behavior is not recorded.
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Section title="Expected behavior (not recorded)">
                <p className="text-sm text-slate-300">{data.report.expected}</p>
              </Section>
              <Section title="Actual behavior">
                <p className="text-sm text-slate-300">{data.report.actual}</p>
              </Section>
              <Section title="Root cause (not determined)">
                <p className="text-sm text-slate-300">{data.report.rootCause}</p>
              </Section>
            </div>
          </section>

          <Section title="Evidence: screenshots">
            {data.report.relevantScreenshots.length === 0 ? (
              <p className="text-sm text-slate-500">No screenshots were captured.</p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {data.report.relevantScreenshots.map((screenshot) => (
                  <figure key={screenshot.seq} className="w-48 space-y-1">
                    {screenshot.url ? (
                      <img
                        src={screenshot.url}
                        alt={`Screenshot at event ${screenshot.seq}`}
                        loading="lazy"
                        className="h-28 w-full rounded-md border border-slate-800 bg-slate-950 object-cover"
                      />
                    ) : (
                      <div className="flex h-28 w-full items-center justify-center rounded-md border border-dashed border-slate-700 px-2 text-center text-[11px] text-slate-500">
                        Image missing
                      </div>
                    )}
                    <figcaption className="text-[11px] text-slate-500">
                      #{screenshot.seq}
                      {screenshot.reason ? ` · ${screenshot.reason}` : ""}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </Section>

          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer select-none">View Markdown</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-400">
              {data.markdown}
            </pre>
          </details>
        </div>
      )}
    </section>
  );
}
