import { useMemo, useState } from "react";
import type { SessionSummary, SessionDetailResponse } from "@bugreplay/shared";
import { formatDateTime, formatDuration, shortId } from "../format";

interface Props {
  sessions: SessionSummary[];
  details: Record<string, SessionDetailResponse>;
  onSelectSession: (id: string) => void;
}

function elapsed(s: SessionSummary): number {
  const end = s.endedAt ?? (s.state === "recording" ? Date.now() : s.startedAt);
  return Math.max(0, end - s.startedAt);
}

function errorCount(details: Record<string, SessionDetailResponse>, id: string): number {
  const d = details[id];
  if (!d) return 0;
  return d.events.filter((e) => e.type === "console-error" || e.type === "page-error" || e.type === "request-failed").length;
}

export default function SessionsPage({ sessions, details, onSelectSession }: Props) {
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<"all" | "recording" | "stopped">("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (stateFilter !== "all" && s.state !== stateFilter) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.url.toLowerCase().includes(q)
      );
    });
  }, [sessions, query, stateFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">Sessions</h1>
        <p className="mt-1 text-sm text-slate-400">
          All recorded browser sessions stored in the local database.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          placeholder="Search by id, title, or URL"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full max-w-sm rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as "all" | "recording" | "stopped")}
          className="rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none"
        >
          <option value="all">All states</option>
          <option value="recording">Recording</option>
          <option value="stopped">Stopped</option>
        </select>
        <span className="text-xs text-slate-500">{filtered.length} of {sessions.length}</span>
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 px-4 py-10 text-center">
          <p className="text-sm text-slate-300">No sessions recorded yet</p>
          <p className="mt-1 text-xs text-slate-500">Record a session with the BugReplay extension, then reload.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 px-4 py-10 text-center">
          <p className="text-sm text-slate-300">No sessions match your filters</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left">Session ID</th>
                <th className="px-4 py-2 text-left">Status</th>
                <th className="px-4 py-2 text-right">Events</th>
                <th className="px-4 py-2 text-right">Screenshots</th>
                <th className="px-4 py-2 text-right">Errors</th>
                <th className="px-4 py-2 text-left">Started</th>
                <th className="px-4 py-2 text-right">Duration</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {filtered.map((s) => (
                <tr key={s.id} data-session-id={s.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2 font-mono text-xs text-slate-400" title={s.id}>
                    {shortId(s.id)}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1 ${
                        s.state === "recording"
                          ? "bg-amber-500/10 text-amber-300 ring-amber-500/30"
                          : "bg-slate-500/10 text-slate-300 ring-slate-500/30"
                      }`}
                    >
                      {s.state}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right text-slate-300">{s.eventCount}</td>
                  <td className="px-4 py-2 text-right text-slate-300">{s.screenshotCount}</td>
                  <td className="px-4 py-2 text-right text-slate-300">{errorCount(details, s.id)}</td>
                  <td className="px-4 py-2 text-xs text-slate-400" title={formatDateTime(s.startedAt)}>
                    {formatDateTime(s.startedAt)}
                  </td>
                  <td className="px-4 py-2 text-right text-xs text-slate-400">{formatDuration(elapsed(s))}</td>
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
      )}
    </div>
  );
}