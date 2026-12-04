interface Props {
  view: string;
  onNavigate: (view: string) => void;
  online: boolean | null;
}

const ITEMS: { id: string; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "◎" },
  { id: "sessions", label: "Sessions", icon: "☰" },
  { id: "bugreports", label: "Bug Reports", icon: "⚠" },
  { id: "replay", label: "Replay Activity", icon: "▶" },
];

export default function Sidebar({ view, onNavigate, online }: Props) {
  const dot =
    online === true ? "bg-emerald-400" : online === false ? "bg-rose-500" : "bg-amber-400";

  return (
    <aside className="flex w-full flex-col gap-1 border-b border-slate-800 bg-slate-950/80 p-3 lg:w-60 lg:border-b-0 lg:border-r lg:p-4">
      <div className="mb-3 flex items-center gap-2 px-1">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500/15 text-sm font-semibold text-indigo-300 ring-1 ring-inset ring-indigo-400/30">
          BR
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-slate-100">BugReplay</p>
          <p className="text-[10px] uppercase tracking-wider text-slate-500">Dashboard</p>
        </div>
      </div>

      <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col" aria-label="Dashboard sections">
        {ITEMS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm transition ${
                active
                  ? "bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-400/30"
                  : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
              }`}
            >
              <span aria-hidden="true" className="text-xs">
                {item.icon}
              </span>
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-auto hidden items-center gap-2 px-1 pt-4 text-[11px] uppercase tracking-wider text-slate-500 lg:flex">
        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
        {online === true ? "server online" : online === false ? "server offline" : "checking"}
      </div>
    </aside>
  );
}