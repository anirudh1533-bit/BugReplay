import { useMemo, useState } from "react";
import type { CaptureEvent, SessionDetailResponse, ScreenshotMeta } from "@bugreplay/shared";
import { describeEvent, EVENT_BADGE, EVENT_DOT, EVENT_LABEL } from "../events";
import { formatClock, formatDateTime, formatDuration, shortId } from "../format";

function MissingScreenshot({ children }: { children: string }) {
  return (
    <p className="rounded-lg border border-dashed border-slate-700 bg-slate-950/60 px-3 py-4 text-xs text-slate-500">
      {children}
    </p>
  );
}

function ScreenshotImage({ screenshot, seq }: { screenshot: ScreenshotMeta; seq: number }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <MissingScreenshot>Screenshot file is missing on disk.</MissingScreenshot>;
  }

  return (
    <figure className="space-y-1">
      <img
        src={screenshot.url}
        alt={`Screenshot captured at event ${seq}`}
        data-shot={screenshot.id}
        loading="lazy"
        onError={() => setFailed(true)}
        className="max-h-96 w-full max-w-xl rounded-lg border border-slate-800 bg-slate-950 object-contain"
      />
      <figcaption className="text-[11px] text-slate-500">
        {screenshot.mime} · {Math.round(screenshot.bytes / 1024)} KB
      </figcaption>
    </figure>
  );
}

function ScreenshotForEvent({
  event,
  screenshots,
}: {
  event: CaptureEvent;
  screenshots: Map<string, ScreenshotMeta>;
}) {
  const ref = typeof event.data?.screenshotId === "string" ? event.data.screenshotId : null;
  if (!ref) return <MissingScreenshot>No screenshot reference on this event.</MissingScreenshot>;

  const screenshot = screenshots.get(ref);
  if (!screenshot) {
    return <MissingScreenshot>Screenshot missing from this session (never uploaded).</MissingScreenshot>;
  }

  return <ScreenshotImage screenshot={screenshot} seq={event.seq} />;
}

export default function SessionTimeline({ detail }: { detail: SessionDetailResponse }) {
  const { session, events, screenshots } = detail;
  const shots = useMemo(() => new Map(screenshots.map((shot) => [shot.id, shot])), [screenshots]);
  const ordered = useMemo(() => [...events].sort((a, b) => a.seq - b.seq), [events]);

  const ended = session.endedAt ?? (session.state === "recording" ? Date.now() : session.startedAt);
  const duration = formatDuration(Math.max(0, ended - session.startedAt));

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-mono uppercase" title={session.id}>
            {shortId(session.id)}
          </span>
          <span>·</span>
          <span>{formatDateTime(session.startedAt)}</span>
          <span>·</span>
          <span>{duration}</span>
          <span>·</span>
          <span>
            {session.state} · {events.length} events · {screenshots.length} screenshots
          </span>
        </div>

        <h2 className="text-xl font-semibold tracking-tight">{session.title || "Untitled session"}</h2>
        <p className="text-xs text-slate-500">Recorded browser events in chronological order.</p>
        <p className="break-all text-xs text-slate-400">{session.url}</p>
        <p className="text-[11px] text-slate-500">
          Viewport {session.viewport.width}×{session.viewport.height} · {session.userAgent}
        </p>
      </header>

      {ordered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-700 px-4 py-10 text-center">
          <p className="text-sm text-slate-300">No events captured</p>
          <p className="mt-1 text-xs text-slate-500">
            This session exists in SQLite but its log is empty.
          </p>
        </div>
      ) : (
        <ol className="space-y-0" aria-label="Recorded events">
          {ordered.map((event) => (
            <li
              key={event.id}
              className="relative border-l border-slate-800 pb-6 pl-6 last:border-transparent last:pb-0"
            >
              <span
                className={`absolute -left-[5px] top-2 h-2.5 w-2.5 rounded-full ${EVENT_DOT[event.type]}`}
                aria-hidden="true"
              />

              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <span data-seq={event.seq} className="font-mono text-slate-400">
                  #{event.seq}
                </span>
                <span className="font-mono" title={formatDateTime(event.ts)}>
                  {formatClock(event.ts)}
                </span>
                <span className="font-mono">
                  +{((event.ts - session.startedAt) / 1000).toFixed(2)}s
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium tracking-wider ring-1 ${EVENT_BADGE[event.type]}`}
                  title={`Event type: ${event.type}`}
                >
                  {EVENT_LABEL[event.type]}
                </span>
              </div>

              <p className="mt-1 break-words text-sm text-slate-200">{describeEvent(event)}</p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-slate-600">{event.url}</p>

              <details className="mt-2 text-xs text-slate-500">
                <summary className="cursor-pointer select-none hover:text-slate-300">
                  Technical details
                </summary>
                <div className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-400">
                  <div>type: {event.type}</div>
                  <div>seq: {event.seq}</div>
                  <div>time: {formatDateTime(event.ts)}</div>
                  <div className="break-all">url: {event.url}</div>
                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-950 p-2 text-slate-500">
                    {JSON.stringify(event.data ?? {}, null, 2)}
                  </pre>
                </div>
              </details>

              {event.type === "screenshot" ? (
                <div className="mt-3">
                  <ScreenshotForEvent event={event} screenshots={shots} />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
