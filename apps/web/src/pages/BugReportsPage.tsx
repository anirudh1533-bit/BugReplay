import type { SessionSummary, SessionDetailResponse } from "@bugreplay/shared";
import { shortId } from "../format";

interface Props {
  sessions: SessionSummary[];
  details: Record<string, SessionDetailResponse>;
  onSelectSession: (id: string) => void;
}

function errorCount(details: Record<string, SessionDetailResponse>, id: string): number {
  const d = details[id];
  if (!d) return 0;
  return d.events.filter((e) => e.type === "console-error" || e.type === "page-error" || e.type === "request-failed").length;
}

export default function BugReportsPage({ sessions, details, onSelectSession }: Props) {
  const withErrors = sessions
    .map((s) => ({ s, errors: errorCount(details, s.id) }))
    .sort((a, b) => b.errors - a.errors || b.s.startedAt - a.s.startedAt);

  const totalErrors = withErrors.reduce((a, b) => a + b.errors, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">Bug Reports</h1>
        <p className="mt-1 text-sm text-slate-400">
          Sessions with captured errors. Open a session to view its deterministic bug report.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Sessions with errors</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-100">
            {withErrors.filter((x) => x.errors > 0).length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Total errors</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-100">{totalErrors}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Sessions</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-100">{sessions.length}</p>
        </div>
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 px-4 py-10 text-center">
          <p className="text-sm text-slate-300">No sessions recorded yet</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left">Session ID</th>
                <th className="px-4 py-2 text-left">Title / URL</th>
                <th className="px-4 py-2 text-right">Errors</th>
                <th className="px-4 py-2 text-right">Events</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {withErrors.map(({ s, errors }) => (
                <tr key={s.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2 font-mono text-xs text-slate-400" title={s.id}>
                    {shortId(s.id)}
                  </td>
                  <td className="px-4 py-2 text-slate-200">
                    <span className="block truncate">{s.title || s.url}</span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <span
                      className={`font-mono ${
                        errors > 0 ? "text-rose-300" : "text-slate-500"
                      }`}
                    >
                      {errors}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right text-slate-300">{s.eventCount}</td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectSession(s.id)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-600 hover:bg-slate-800"
                    >
                      View report
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}