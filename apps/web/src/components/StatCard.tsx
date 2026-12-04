interface Props {
  label: string;
  value: string | number;
  hint?: string;
  empty?: boolean;
  emptyText?: string;
}

export default function StatCard({ label, value, hint, empty, emptyText }: Props) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
      <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</p>
      {empty ? (
        <p className="mt-2 text-sm text-slate-500">{emptyText ?? "No data available"}</p>
      ) : (
        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-100">{value}</p>
      )}
      {hint ? <p className="mt-1 text-[11px] text-slate-500">{hint}</p> : null}
    </div>
  );
}