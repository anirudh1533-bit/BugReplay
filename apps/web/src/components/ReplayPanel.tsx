import { useEffect, useState } from "react";
import type { ReplayRun, ReplayStateResponse } from "@bugreplay/shared";
import { apiGet, apiPost } from "../api";
import { formatDuration } from "../format";

const STATUS_STYLE: Record<ReplayRun["status"], string> = {
  passed: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  failed: "bg-rose-500/10 text-rose-300 ring-rose-500/30",
  error: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
};

const STATUS_EXPLANATION: Record<ReplayRun["status"], string> = {
  passed: "Passed: the replay completed successfully.",
  failed: "Failed: a replay step failed.",
  error: "Error: the replay could not run.",
};

const STEP_DOT: Record<"passed" | "failed" | "skipped", string> = {
  passed: "bg-emerald-400",
  failed: "bg-rose-500",
  skipped: "bg-slate-600",
};

function StatusBadge({ status }: { status: ReplayRun["status"] }) {
  return (
    <span
      data-replay-status={status}
      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1 ${STATUS_STYLE[status]}`}
    >
      {status === "passed" ? "replay passed" : status === "failed" ? "replay failed" : "replay error"}
    </span>
  );
}

export default function ReplayPanel({ sessionId }: { sessionId: string }) {
  const [run, setRun] = useState<ReplayRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRun(null);
    setLoading(true);
    setRequestError(null);

    apiGet<ReplayStateResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/replay`)
      .then((body) => {
        if (!cancelled) setRun(body.run);
      })
      .catch((error: unknown) => {
        if (!cancelled) setRequestError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  async function startReplay() {
    setBusy(true);
    setRequestError(null);
    try {
      const body = await apiPost<{ run: ReplayRun }>(
        `/api/sessions/${encodeURIComponent(sessionId)}/replay`,
      );
      setRun(body.run);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const passedSteps = run?.steps.filter((step) => step.status === "passed").length ?? 0;

  return (
    <section
      data-replay-panel={sessionId}
      className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/40 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-medium uppercase tracking-wider text-slate-300">Replay</h3>
          {run ? <StatusBadge status={run.status} /> : null}
        </div>
        <button
          type="button"
          data-replay-run
          onClick={startReplay}
          disabled={busy || loading}
          className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-40"
        >
          {busy ? "Replaying…" : run ? "Run replay again" : "Run replay"}
        </button>
      </div>

      <p className="text-xs text-slate-500">
        Generates a Playwright test from the recorded actions and runs it locally against the
        recorded URL. Nothing leaves this machine.
      </p>

      {run ? (
        <p className="text-xs text-slate-400">{STATUS_EXPLANATION[run.status]}</p>
      ) : null}

      {requestError ? (
        <p className="rounded-lg bg-rose-950/60 px-3 py-2 text-sm text-rose-300">
          Replay request failed: {requestError}
        </p>
      ) : loading ? (
        <p className="text-sm text-slate-500">Loading replay state…</p>
      ) : !run ? (
        <p className="text-sm text-slate-500">No replay has run for this session yet.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
            <span>
              {passedSteps}/{run.steps.length} steps replayed
            </span>
            <span>{formatDuration(run.durationMs)}</span>
            <span>{run.unsupported.length} unsupported</span>
            <span className="min-w-0 break-all font-mono text-slate-500">{run.testPath}</span>
          </div>

          {run.error ? (
            <div data-replay-error className="rounded-lg bg-rose-950/60 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wider text-rose-400">
                {run.failedStep ? `Failed step ${run.failedStep.title}` : "Replay error"}
              </p>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-rose-200">
                {run.error}
              </pre>
            </div>
          ) : null}

          {run.failedStep ? (
            <p data-replay-failed-step className="text-xs text-slate-400">
              Stopped at <span className="font-mono text-rose-300">{run.failedStep.title}</span>
            </p>
          ) : null}

          <ol className="space-y-1 text-xs">
            {run.steps.map((step, index) => (
              <li key={`${step.seq}-${index}`} className="flex items-start gap-2">
                <span
                  className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${STEP_DOT[step.status]}`}
                  aria-hidden="true"
                />
                <span
                  className={`min-w-0 break-words ${
                    step.status === "failed"
                      ? "font-mono text-rose-300"
                      : step.status === "passed"
                        ? "font-mono text-slate-300"
                        : "font-mono text-slate-600"
                  }`}
                >
                  {step.title}
                </span>
                <span className="shrink-0 text-[10px] uppercase tracking-wider text-slate-600">
                  {step.status}
                </span>
              </li>
            ))}
          </ol>

          <div data-replay-unsupported className="space-y-1">
            <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Unsupported actions ({run.unsupported.length})
            </h4>
            <p className="text-[11px] text-slate-500">
              Unsupported: an action could not be reproduced automatically.
            </p>
            {run.unsupported.length === 0 ? (
              <p className="text-xs text-slate-500">Every recorded action was replayable.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {run.unsupported.map((step, index) => (
                  <li key={`${step.seq}-${index}`} className="rounded-md bg-amber-500/5 px-2 py-1">
                    <span className="font-mono text-amber-200">{step.title}</span>
                    <span className="text-slate-400"> — {step.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer select-none">Test output</summary>
            <pre
              data-replay-output
              className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-400"
            >
              {run.output || "Playwright produced no output."}
            </pre>
          </details>

          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer select-none">Generated test</summary>
            <pre
              data-replay-code
              className="mt-2 max-h-72 overflow-auto whitespace-pre rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-400"
            >
              {run.testCode}
            </pre>
          </details>
        </div>
      )}
    </section>
  );
}
