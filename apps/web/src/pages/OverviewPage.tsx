import type { SessionSummary, SessionDetailResponse, ReplayRun } from "@bugreplay/shared";
import StatCard from "../components/StatCard";
import { BarChart, LineChart, HorizontalBarChart } from "../components/Charts";
import { shortId } from "../format";
import SessionList from "../components/SessionList";

interface Props {
  sessions: SessionSummary[];
  details: Record<string, SessionDetailResponse>;
  replays: Record<string, ReplayRun | null>;
  onSelectSession: (id: string) => void;
}

const ERROR_TYPES = new Set(["console-error", "page-error", "request-failed"]);

export default function OverviewPage({ sessions, details, replays, onSelectSession }: Props) {
  const totalEvents = sessions.reduce((a, s) => a + s.eventCount, 0);
  const totalScreenshots = sessions.reduce((a, s) => a + s.screenshotCount, 0);

  let errorsDetected = 0;
  const eventCounts: Record<string, number> = {};
  const errorCounts: Record<string, number> = {
    "page-error": 0,
    "console-error": 0,
    "request-failed": 0,
  };
  for (const s of sessions) {
    const d = details[s.id];
    if (!d) continue;
    for (const e of d.events) {
      eventCounts[e.type] = (eventCounts[e.type] ?? 0) + 1;
      if (ERROR_TYPES.has(e.type)) {
        errorsDetected += 1;
        if (e.type in errorCounts) errorCounts[e.type] = (errorCounts[e.type] ?? 0) + 1;
      }
    }
  }

  // sessions over time
  const byDay: Record<string, number> = {};
  for (const s of sessions) {
    const day = new Date(s.startedAt).toISOString().slice(0, 10);
    byDay[day] = (byDay[day] ?? 0) + 1;
  }
  const sessionActivity = Object.entries(byDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, value]) => ({ label: label.slice(5), value }));

  const eventDist = [
    { label: "Clicks", value: eventCounts["click"] ?? 0 },
    { label: "Inputs", value: eventCounts["input"] ?? 0 },
    { label: "Navigation", value: eventCounts["navigation"] ?? 0 },
    { label: "Errors", value: (eventCounts["console-error"] ?? 0) + (eventCounts["page-error"] ?? 0) + (eventCounts["request-failed"] ?? 0) },
    { label: "Other", value: (eventCounts["keypress"] ?? 0) + (eventCounts["scroll"] ?? 0) + (eventCounts["screenshot"] ?? 0) },
  ];

  const errorOverview = [
    { label: "Page errors", value: errorCounts["page-error"] ?? 0 },
    { label: "Console errors", value: errorCounts["console-error"] ?? 0 },
    { label: "Failed requests", value: errorCounts["request-failed"] ?? 0 },
  ];

  // replay stats
  const replayRuns = sessions.map((s) => replays[s.id]).filter((r): r is ReplayRun => !!r);
  const replayPassed = replayRuns.filter((r) => r.status === "passed").length;
  const replayFailed = replayRuns.filter((r) => r.status === "failed").length;
  const replayError = replayRuns.filter((r) => r.status === "error").length;
  const hasReplay = replayRuns.length > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100">Overview</h1>
        <p className="mt-1 text-sm text-slate-400">
          Recorded sessions, captured events, and detected errors from your local database.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total Sessions" value={sessions.length} />
        <StatCard label="Total Events" value={totalEvents} />
        <StatCard label="Errors Detected" value={errorsDetected} />
        <StatCard label="Screenshots Captured" value={totalScreenshots} />
        <StatCard
          label="Replay Pass Rate"
          value={hasReplay ? `${Math.round((replayPassed / replayRuns.length) * 100)}%` : "—"}
          empty={!hasReplay}
          emptyText="No replay data available"
          hint={hasReplay ? `${replayPassed}/${replayRuns.length} passed` : "Run a replay from a session"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <LineChart data={sessionActivity} title="Session Activity (sessions per day)" emptyMessage="No sessions recorded yet" />
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <HorizontalBarChart data={eventDist} title="Event Distribution" emptyMessage="No events captured yet" />
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <BarChart data={errorOverview} title="Error Overview" color="#f43f5e" emptyMessage="No errors detected" />
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          {hasReplay ? (
            <BarChart
              data={[
                { label: "Passed", value: replayPassed },
                { label: "Failed", value: replayFailed },
                { label: "Error", value: replayError },
              ]}
              title="Replay Results"
              color="#10b981"
            />
          ) : (
            <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-500">
              No replay data available
            </div>
          )}
        </div>
      </div>

      <SessionList sessions={sessions} error={null} selectedId={null} onSelect={onSelectSession} />
    </div>
  );
}