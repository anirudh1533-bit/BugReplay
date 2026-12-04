import { useCallback, useEffect, useState } from "react";
import type {
  HealthResponse,
  SessionDetailResponse,
  SessionListResponse,
  SessionSummary,
  ReplayRun,
} from "@bugreplay/shared";
import { ApiError, apiGet } from "./api";
import BugReportPanel from "./components/BugReportPanel";
import ReplayPanel from "./components/ReplayPanel";
import SessionTimeline from "./components/SessionTimeline";
import Sidebar from "./components/Sidebar";
import OverviewPage from "./pages/OverviewPage";
import SessionsPage from "./pages/SessionsPage";
import BugReportsPage from "./pages/BugReportsPage";
import ReplayActivityPage from "./pages/ReplayActivityPage";

type View = "overview" | "sessions" | "bugreports" | "replay" | "session";

function viewFromHash(): View {
  const parsed = parseHash();
  return parsed.view;
}

function parseHash(): { view: View; sessionId: string | null } {
  const raw = window.location.hash.replace(/^#/, "").trim();
  if (!raw) return { view: "overview", sessionId: null };
  if (raw.startsWith("/")) {
    const path = raw.replace(/^\/+/, "");
    if (path === "sessions") return { view: "sessions", sessionId: null };
    if (path === "bugreports" || path === "bug-reports") return { view: "bugreports", sessionId: null };
    if (path === "replay" || path === "replay-activity") return { view: "replay", sessionId: null };
    if (path === "overview") return { view: "overview", sessionId: null };
    const m = path.match(/^session\/(.+)$/);
    if (m && m[1]) return { view: "session", sessionId: decodeURIComponent(m[1]) };
    return { view: "overview", sessionId: null };
  }
  return { view: "session", sessionId: raw };
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-4 py-10 text-center">
      <p className="text-sm text-slate-200">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{body}</p>
    </div>
  );
}

export default function App() {
  const initial = parseHash();
  const [online, setOnline] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, SessionDetailResponse>>({});
  const [replays, setReplays] = useState<Record<string, ReplayRun | null>>({});
  const [view, setView] = useState<View>(initial.view);
  const [selectedId, setSelectedId] = useState<string | null>(initial.sessionId);
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<{ status: number; message: string } | null>(null);

  // health + sessions
  useEffect(() => {
    let cancelled = false;

    apiGet<HealthResponse>("/health")
      .then((body) => {
        if (!cancelled) setOnline(body.ok && body.sqlite === "ok");
      })
      .catch(() => {
        if (!cancelled) setOnline(false);
      });

    apiGet<SessionListResponse>("/api/sessions")
      .then((body) => {
        if (cancelled) return;
        setSessions(body.sessions);
        setSelectedId((current) => current ?? body.sessions[0]?.id ?? null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setSessions([]);
        setListError(error instanceof Error ? error.message : String(error));
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // load details for all sessions (for metrics)
  useEffect(() => {
    if (!sessions) return;
    let cancelled = false;
    const toLoad = sessions.filter((s) => !details[s.id]);
    if (toLoad.length === 0) return;

    (async () => {
      const concurrency = 6;
      const queue = [...toLoad];
      const workers: Promise<void>[] = [];
      for (let i = 0; i < concurrency; i++) {
        workers.push(
          (async () => {
            while (queue.length > 0 && !cancelled) {
              const s = queue.shift();
              if (!s) break;
              try {
                const d = await apiGet<SessionDetailResponse>(
                  `/api/sessions/${encodeURIComponent(s.id)}`,
                );
                if (!cancelled) setDetails((prev) => ({ ...prev, [s.id]: d }));
              } catch {
                // ignore; detail unavailable
              }
            }
          })(),
        );
      }
      await Promise.all(workers);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions]);

  // load replay states for all sessions
  useEffect(() => {
    if (!sessions) return;
    let cancelled = false;
    const toLoad = sessions.filter((s) => !(s.id in replays));
    if (toLoad.length === 0) return;

    (async () => {
      const concurrency = 6;
      const queue = [...toLoad];
      const workers: Promise<void>[] = [];
      for (let i = 0; i < concurrency; i++) {
        workers.push(
          (async () => {
            while (queue.length > 0 && !cancelled) {
              const s = queue.shift();
              if (!s) break;
              try {
                const r = await apiGet<{ run: ReplayRun | null }>(
                  `/api/sessions/${encodeURIComponent(s.id)}/replay`,
                );
                if (!cancelled) setReplays((prev) => ({ ...prev, [s.id]: r.run }));
              } catch {
                if (!cancelled) setReplays((prev) => ({ ...prev, [s.id]: null }));
              }
            }
          })(),
        );
      }
      await Promise.all(workers);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions]);

  // hash sync
  useEffect(() => {
    const onHashChange = () => {
      const p = parseHash();
      setView(p.view);
      if (p.sessionId) setSelectedId(p.sessionId);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // load selected session detail
  useEffect(() => {
    if (view !== "session" || !selectedId) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }

    // reuse cached detail if available
    if (details[selectedId]) {
      setDetail(details[selectedId]);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }

    let cancelled = false;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);

    apiGet<SessionDetailResponse>(`/api/sessions/${encodeURIComponent(selectedId)}`)
      .then((body) => {
        if (cancelled) return;
        setDetail(body);
        setDetails((prev) => ({ ...prev, [selectedId]: body }));
        setDetailLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setDetailError({
          status: error instanceof ApiError ? error.status : 0,
          message: error instanceof Error ? error.message : String(error),
        });
        setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [view, selectedId, details]);

  const selectSession = useCallback((id: string) => {
    setSelectedId(id);
    if (window.location.hash !== `#${id}`) window.location.hash = id;
    setView("session");
  }, []);

  const navigate = useCallback((v: string) => {
    const viewMap: Record<string, View> = {
      overview: "overview",
      sessions: "sessions",
      bugreports: "bugreports",
      replay: "replay",
    };
    const nv = (viewMap[v] ?? "overview") as View;
    setView(nv);
    window.location.hash = `#/${v === "bugreports" ? "bugreports" : v === "replay" ? "replay" : v}`;
  }, []);

  const dot =
    online === true ? "bg-emerald-400" : online === false ? "bg-rose-500" : "bg-amber-400";

  return (
    <div className="flex min-h-full flex-col bg-slate-950 text-slate-100 lg:flex-row">
      <Sidebar view={view} onNavigate={navigate} online={online} />

      <main className="flex-1 overflow-y-auto px-4 py-6 lg:px-8 lg:py-8">
        {view === "overview" ? (
          sessions === null ? (
            <div className="space-y-3">
              <div className="h-8 w-48 animate-pulse rounded bg-slate-800" />
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {[0, 1, 2, 3, 4].map((k) => (
                  <div key={k} className="h-20 animate-pulse rounded-xl bg-slate-800/40" />
                ))}
              </div>
            </div>
          ) : listError ? (
            <Notice title="Could not load sessions" body={listError} />
          ) : (
            <OverviewPage
              sessions={sessions}
              details={details}
              replays={replays}
              onSelectSession={selectSession}
            />
          )
        ) : view === "sessions" ? (
          sessions === null ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : listError ? (
            <Notice title="Could not load sessions" body={listError} />
          ) : (
            <SessionsPage sessions={sessions} details={details} onSelectSession={selectSession} />
          )
        ) : view === "bugreports" ? (
          sessions === null ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : listError ? (
            <Notice title="Could not load sessions" body={listError} />
          ) : (
            <BugReportsPage sessions={sessions} details={details} onSelectSession={selectSession} />
          )
        ) : view === "replay" ? (
          sessions === null ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : listError ? (
            <Notice title="Could not load sessions" body={listError} />
          ) : (
            <ReplayActivityPage sessions={sessions} replays={replays} onSelectSession={selectSession} />
          )
        ) : (
          // session detail
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => navigate("sessions")}
                className="text-xs text-slate-400 hover:text-white"
              >
                ← Back to sessions
              </button>
              {selectedId ? (
                <span className="font-mono text-xs text-slate-500" title={selectedId}>
                  {selectedId.slice(0, 8)}
                </span>
              ) : null}
            </div>

            {detailLoading ? (
              <p className="text-sm text-slate-500">Loading timeline…</p>
            ) : detailError ? (
              detailError.status === 404 ? (
                <Notice
                  title="Session not found"
                  body={`No session with id ${selectedId ?? "—"} exists in the local database.`}
                />
              ) : (
                <Notice title="Could not load session" body={detailError.message} />
              )
            ) : detail ? (
              <div className="space-y-8">
                <BugReportPanel sessionId={detail.session.id} />
                <ReplayPanel sessionId={detail.session.id} />
                <SessionTimeline detail={detail} />
              </div>
            ) : (
              <Notice
                title={sessions && sessions.length > 0 ? "Select a session" : "Nothing to show yet"}
                body={
                  sessions && sessions.length > 0
                    ? "Pick a recording from the list to inspect its timeline."
                    : "Record a session with the extension, then reload this page."
                }
              />
            )}
          </div>
        )}
      </main>

      {/* mobile server status */}
      <div className="flex items-center gap-2 border-t border-slate-800 px-4 py-2 text-[11px] uppercase tracking-wider text-slate-500 lg:hidden">
        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
        {online === true ? "server online" : online === false ? "server offline" : "checking"}
      </div>
    </div>
  );
}