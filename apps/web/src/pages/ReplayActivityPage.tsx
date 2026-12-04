import type { SessionSummary, ReplayRun } from "@bugreplay/shared";
import { formatDuration, shortId } from "../format";

interface Props {
  sessions: SessionSummary[];
  replays: Record<string, ReplayRun | null>;
  onSelectSession: (id: string) => void;
}

export default function ReplayActivityPage({ sessions, replays, onSelectSession }: Props) {
  const rows = sessions
    .map((s) => ({ s, run: replays[s.id] ?? null }))
    .filter((x) => x.run !== null) as { s: SessionSummary; run: ReplayRun }[];

  const passed = rows.filter((r) => r.run.status === "passed").length;
  const failed = rows.filter((r) => r.run.status === "failed").length;
  const errored = rows.filter((r) => r.run.status === "error").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">Replay Activity</h1>
        <p className="mt-1 text-sm text-slate-400">
          Playwright replay runs executed during this server session. Replay results are kept in
          memory and reset when the server restarts.
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 px-6 py-12 text-center">
          <p className="text-sm text-slate-300">No replay activity yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Open a session and run a replay to see results here.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Passed</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-300">{passed}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Failed</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-rose-300">{failed}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Errors</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-amber-300">{errored}</p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">Session ID</th>
                  <th className="px-4 py-2 text-left">Status</th>
                  <th className="px-4 py-2 text-right">Steps</th>
                  <th className="px-4 py-2 text-right">Unsupported</th>
                  <th className="px-4 py-2 text-right">Duration</th>
                  <th className="px-4 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {rows.map(({ s, run }) => (
                  <tr key={s.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2 font-mono text-xs text-slate-400" title={s.id}>
                      {shortId(s.id)}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        data-replay-status={run.status}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1 ${
                          run.status === "passed"
                            ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
                            : run.status === "failed"
                              ? "bg-rose-500/10 text-rose-300 ring-rose-500/30"
                              : "bg-amber-500/10 text-amber-300 ring-amber-500/30"
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right text-slate-300">
                      {run.steps.filter((st) => st.status === "passed").length}/{run.steps.length}
                    </td>
                    <td className="px-4 py-2 text-right text-slate-300">{run.unsupported.length}</td>
                    <td className="px-4 py-2 text-right text-xs text-slate-400">{formatDuration(run.durationMs)}</td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectSession(s.id)}
                        className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 hover:bg-slate-800"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}