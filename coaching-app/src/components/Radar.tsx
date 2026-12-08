/** Six-axis radar (hexagon). `values` are 0-5; 0 means not answered yet. */
export function Radar({
  values,
  labels,
  size = 300,
  color = "#7b4fd6",
  highlight,
}: {
  values: number[];
  labels: string[];
  size?: number;
  color?: string;
  highlight?: number;
}) {
  const n = labels.length;
  const pad = 40;
  const c = size / 2;
  const r = c - pad;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [c + Math.cos(a) * r * (v / 5), c + Math.sin(a) * r * (v / 5)] as const;
  };
  const ring = (v: number) => labels.map((_, i) => pt(i, v).join(",")).join(" ");
  const shape = values.map((v, i) => pt(i, v).join(",")).join(" ");
  const any = values.some((v) => v > 0);
  return (
    <svg viewBox={`-90 -6 ${size + 180} ${size + 12}`} width="100%" role="img" aria-label={`Leverage chart: ${values.join(", ")} out of 5`} className="chart radar">
      {[1, 2, 3, 4, 5].map((v) => (
        <polygon key={v} points={ring(v)} fill={v === 5 ? "#faf8f3" : "none"} stroke="#e3ded2" strokeWidth={1} />
      ))}
      {labels.map((_, i) => {
        const [x, y] = pt(i, 5);
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="#e3ded2" />;
      })}
      {any && <polygon points={shape} fill={color} fillOpacity={0.28} stroke={color} strokeWidth={2.5} strokeLinejoin="round" />}
      {values.map((v, i) => {
        if (!v) return null;
        const [x, y] = pt(i, v);
        return <circle key={i} cx={x} cy={y} r={4.5} fill={color} />;
      })}
      {labels.map((l, i) => {
        const [x, y] = pt(i, 6.05);
        const v = values[i];
        return (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor={Math.abs(x - c) < 4 ? "middle" : x > c ? "start" : "end"}
            dominantBaseline="middle"
            style={{ fontWeight: highlight === i ? 700 : 500, fill: highlight === i ? "#1d2433" : undefined }}
          >
            <tspan className="num">{i + 1}</tspan>
            <tspan className="full">. {l}</tspan>
            {v ? ` (${v})` : ""}
          </text>
        );
      })}
    </svg>
  );
}
