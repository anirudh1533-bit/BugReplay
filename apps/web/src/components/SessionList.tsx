import type { SessionSummary } from "@bugreplay/shared";
import { formatClock, formatDateTime, formatDuration, shortId } from "../format";

interface Props {
  sessions: SessionSummary[] | null;
  error: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function elapsed(session: SessionSummary): number {
  const end =
    session.endedAt ?? (session.state === "recording" ? Date.now() : session.startedAt);
  return Math.max(0, end - session.startedAt);
}

function StatusBadge({ state }: { state: SessionSummary["state"] }) {
  const style =
    state === "recording"
      ? "bg-amber-500/10 text-amber-300 ring-amber-500/30"
      : state === "stopped"
        ? "bg-slate-500/10 text-slate-300 ring-slate-500/30"
        : "bg-slate-700/30 text-slate-400 ring-slate-700/50";

  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ring-1 ${style}`}
    >
      {state.charAt(0).toUpperCase() + state.slice(1)}
    </span>
  );
}

export default function SessionList({ sessions, error, selectedId, onSelect }: Props) {
  return (
    <aside className="rounded-xl border border-slate-800 bg-slate-900/50">
      <div className="flex items-baseline justify-between border-b border-slate-800 px-4 py-3">
        <h2 className="text-sm font-medium uppercase tracking-wider text-slate-300">Sessions</h2>
        <span className="text-xs text-slate-500">{sessions?.length ?? 0}</span>
      </div>

      <p className="px-4 py-2 text-xs text-slate-500">
        Recorded browser sessions. Select one to inspect.
      </p>

      {error ? (
        <p className="m-4 rounded-lg bg-rose-950/60 px-3 py-2 text-sm text-rose-300">
          Could not load sessions: {error}
        </p>
      ) : sessions === null ? (
        <ul className="space-y-2 p-3" aria-label="Loading sessions">
          {[0, 1, 2].map((key) => (
            <li key={key} className="h-20 animate-pulse rounded-lg bg-slate-800/40" />
          ))}
        </ul>
      ) : sessions.length === 0 ? (
        <div className="space-y-1 p-6 text-center">
          <p className="text-sm text-slate-300">No recordings yet</p>
          <p className="text-xs text-slate-500">
            Record a session with the BugReplay extension, then reload this page.
          </p>
        </div>
      ) : (
        <ul className="max-h-[70vh] space-y-2 overflow-y-auto p-3">
          {sessions.map((session) => {
            const active = session.id === selectedId;
            return (
              <li key={session.id}>
                <button
                  type="button"
                  data-session-id={session.id}
                  onClick={() => onSelect(session.id)}
                  aria-current={active ? "true" : undefined}
                  title={session.id}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-indigo-500/60 bg-indigo-500/10"
                      : "border-slate-800 bg-slate-950/40 hover:border-slate-700 hover:bg-slate-900"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-slate-400">{shortId(session.id)}</span>
                    <StatusBadge state={session.state} />
                  </div>

                  <div className="mt-1 truncate text-sm text-slate-200">
                    {session.title || session.url}
                  </div>

                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <div className="flex gap-1">
                      <dt>Started</dt>
                      <dd
                        className="text-slate-400"
                        title={formatDateTime(session.startedAt)}
                      >
                        {formatClock(session.startedAt)}
                      </dd>
                    </div>
                    <div className="flex gap-1">
                      <dt>Duration</dt>
                      <dd className="text-slate-400">{formatDuration(elapsed(session))}</dd>
                    </div>
                    <div className="flex gap-1">
                      <dt>Events</dt>
                      <dd className="text-slate-400">{session.eventCount}</dd>
                    </div>
                    <div className="flex gap-1">
                      <dt>Screenshots</dt>
                      <dd className="text-slate-400">{session.screenshotCount}</dd>
                    </div>
                  </dl>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
