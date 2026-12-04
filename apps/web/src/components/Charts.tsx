interface BarDatum {
  label: string;
  value: number;
}

interface SeriesDatum {
  label: string;
  value: number;
}

function Empty({ message }: { message: string }) {
  return (
    <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-800 text-xs text-slate-500">
      {message}
    </div>
  );
}

export function BarChart({
  data,
  title,
  color = "#6366f1",
  emptyMessage = "No data available",
}: {
  data: BarDatum[];
  title?: string;
  color?: string;
  emptyMessage?: string;
}) {
  if (!data.length || data.every((d) => d.value === 0)) return <Empty message={emptyMessage} />;

  const width = 480;
  const height = 200;
  const padding = { top: 16, right: 12, bottom: 36, left: 36 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;
  const max = Math.max(...data.map((d) => d.value), 1);
  const barW = chartW / data.length;

  return (
    <div className="w-full">
      {title ? <p className="mb-2 text-xs font-medium text-slate-400">{title}</p> : null}
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={title}>
        {/* y axis */}
        <line
          x1={padding.left}
          y1={padding.top}
          x2={padding.left}
          y2={padding.top + chartH}
          stroke="#334155"
          strokeWidth="1"
        />
        <line
          x1={padding.left}
          y1={padding.top + chartH}
          x2={padding.left + chartW}
          y2={padding.top + chartH}
          stroke="#334155"
          strokeWidth="1"
        />
        {data.map((d, i) => {
          const h = (d.value / max) * chartH;
          const x = padding.left + i * barW + barW * 0.15;
          const w = barW * 0.7;
          const y = padding.top + chartH - h;
          return (
            <g key={i}>
              <rect x={x} y={y} width={w} height={h} fill={color} rx="2" />
              <text
                x={x + w / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="9"
                fill="#64748b"
              >
                {d.label.length > 10 ? d.label.slice(0, 9) + "…" : d.label}
              </text>
              <title>{`${d.label}: ${d.value}`}</title>
            </g>
          );
        })}
        {/* max label */}
        <text x={padding.left - 4} y={padding.top + 4} textAnchor="end" fontSize="9" fill="#64748b">
          {max}
        </text>
        <text x={padding.left - 4} y={padding.top + chartH} textAnchor="end" fontSize="9" fill="#64748b">
          0
        </text>
      </svg>
    </div>
  );
}

export function LineChart({
  data,
  title,
  color = "#6366f1",
  emptyMessage = "No data available",
}: {
  data: SeriesDatum[];
  title?: string;
  color?: string;
  emptyMessage?: string;
}) {
  if (!data.length) return <Empty message={emptyMessage} />;

  const width = 480;
  const height = 200;
  const padding = { top: 16, right: 12, bottom: 36, left: 36 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;
  const max = Math.max(...data.map((d) => d.value), 1);
  const step = data.length > 1 ? chartW / (data.length - 1) : 0;

  const points = data.map((d, i) => {
    const x = padding.left + i * step;
    const y = padding.top + chartH - (d.value / max) * chartH;
    return { x, y, d };
  });
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const last = points[points.length - 1]!;
  const first = points[0]!;
  const area = `${path} L ${last.x} ${padding.top + chartH} L ${first.x} ${padding.top + chartH} Z`;

  return (
    <div className="w-full">
      {title ? <p className="mb-2 text-xs font-medium text-slate-400">{title}</p> : null}
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={title}>
        <line
          x1={padding.left}
          y1={padding.top}
          x2={padding.left}
          y2={padding.top + chartH}
          stroke="#334155"
          strokeWidth="1"
        />
        <line
          x1={padding.left}
          y1={padding.top + chartH}
          x2={padding.left + chartW}
          y2={padding.top + chartH}
          stroke="#334155"
          strokeWidth="1"
        />
        <path d={area} fill={color} fillOpacity="0.12" />
        <path d={path} fill="none" stroke={color} strokeWidth="2" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="3" fill={color} />
            <title>{`${p.d.label}: ${p.d.value}`}</title>
          </g>
        ))}
        {points.map((p, i) =>
          i === 0 || i === points.length - 1 || points.length <= 6 ? (
            <text
              key={`l-${i}`}
              x={p.x}
              y={height - 8}
              textAnchor="middle"
              fontSize="9"
              fill="#64748b"
            >
              {p.d.label.length > 8 ? p.d.label.slice(0, 7) + "…" : p.d.label}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

export function HorizontalBarChart({
  data,
  title,
  color = "#6366f1",
  emptyMessage = "No data available",
}: {
  data: BarDatum[];
  title?: string;
  color?: string;
  emptyMessage?: string;
}) {
  if (!data.length || data.every((d) => d.value === 0)) return <Empty message={emptyMessage} />;

  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="w-full space-y-2">
      {title ? <p className="text-xs font-medium text-slate-400">{title}</p> : null}
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-3 text-xs">
          <span className="w-32 shrink-0 truncate text-slate-300" title={d.label}>
            {d.label}
          </span>
          <div className="h-2 flex-1 rounded-full bg-slate-800">
            <div
              className="h-2 rounded-full"
              style={{ width: `${(d.value / max) * 100}%`, backgroundColor: color }}
            />
          </div>
          <span className="w-8 text-right font-mono text-slate-400">{d.value}</span>
        </div>
      ))}
    </div>
  );
}