import type { WeekPoint } from "@/lib/stats";

/** Bars: tasks completed (left axis). Line: hours spent (right axis). */
export function WeekChart({ data }: { data: WeekPoint[] }) {
  const W = 520;
  const H = 210;
  const L = 34;
  const R = 38;
  const T = 12;
  const B = 28;
  const iw = W - L - R;
  const ih = H - T - B;
  const maxT = Math.max(4, ...data.map((d) => d.tasksCompleted));
  const maxH = Math.max(4, ...data.map((d) => d.hours));
  const niceT = Math.ceil(maxT / 4) * 4;
  const niceH = Math.ceil(maxH / 4) * 4;
  const slot = iw / data.length;
  const bw = Math.min(46, slot * 0.5);
  const x = (i: number) => L + slot * i + slot / 2;
  const yT = (v: number) => T + ih - (v / niceT) * ih;
  const yH = (v: number) => T + ih - (v / niceH) * ih;
  const line = data.map((d, i) => `${x(i)},${yH(d.hours)}`).join(" ");
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="chart" role="img" aria-label={data.map((d) => `${d.label}: ${d.tasksCompleted} tasks, ${d.hours} hours`).join("; ")}>
        {[0, 1, 2, 3, 4].map((k) => {
          const y = T + ih - (k / 4) * ih;
          return (
            <g key={k}>
              <line x1={L} x2={W - R} y1={y} y2={y} stroke="#eee9de" />
              <text x={L - 6} y={y} textAnchor="end" dominantBaseline="middle">
                {(niceT / 4) * k}
              </text>
              <text x={W - R + 6} y={y} dominantBaseline="middle">
                {(niceH / 4) * k}h
              </text>
            </g>
          );
        })}
        {data.map((d, i) => (
          <g key={d.start}>
            <rect x={x(i) - bw / 2} y={yT(d.tasksCompleted)} width={bw} height={T + ih - yT(d.tasksCompleted)} rx={6} fill="#7b4fd6" opacity={0.85} />
            <text x={x(i)} y={H - 8} textAnchor="middle">
              {d.label}
            </text>
          </g>
        ))}
        <polyline points={line} fill="none" stroke="#22a36a" strokeWidth={3} strokeLinejoin="round" />
        {data.map((d, i) => (
          <circle key={i} cx={x(i)} cy={yH(d.hours)} r={4.5} fill="#22a36a" />
        ))}
      </svg>
      <div className="chartkey">
        <span>
          <i style={{ background: "#7b4fd6" }} />
          Tasks Completed (left)
        </span>
        <span>
          <i style={{ background: "#22a36a" }} />
          Hours Spent (right)
        </span>
      </div>
    </>
  );
}
