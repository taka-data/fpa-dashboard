import { useState } from "react";
import { signedPct } from "../lib/format";
import { linear, niceTicks } from "../lib/scale";
import { type Tip, Tooltip, useWidth } from "./Figure";

export type WhiskerRow = { group: string; label: string; value: number; low: number; high: number; p: number; main: boolean };

/** 推定値（点）と区間（線）。ゼロをまたげば「効果なし」と区別できない。 */
export function Whiskers({ rows, ariaLabel }: { rows: WhiskerRow[]; ariaLabel: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const row = 28, head = 24;
  const groups = [...new Set(rows.map((r) => r.group))];
  const left = w < 560 ? 124 : 190, right = 64;
  const ticks = niceTicks(Math.min(...rows.map((r) => r.low)), Math.max(...rows.map((r) => r.high)));
  const x = linear(ticks[0], ticks.at(-1)!, left, w - right);
  const h = groups.length * head + rows.length * row + 28;
  let y = 0;
  return (
    <div className="plot" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={ariaLabel} onPointerLeave={() => setTip(null)}>
          {ticks.map((t) => <g key={t}><line className={t === 0 ? "baseline" : "grid"} x1={x(t)} x2={x(t)} y1={0} y2={h - 24} />
            <text className="tick" x={x(t)} y={h - 8} textAnchor="middle">{signedPct(t)}</text></g>)}
          {groups.map((g) => {
            const gy = y; y += head;
            return (
              <g key={g}>
                <text className="group" x={0} y={gy + 17}>{g}</text>
                {rows.filter((r) => r.group === g).map((r) => {
                  const ry = y; y += row;
                  const color = r.main ? "var(--series-1)" : "var(--muted-mark)";
                  const go = () => setTip({ x: x(r.value), y: ry - 4, title: `${r.group}・${r.label}`, rows: [
                    { label: "推定値", value: signedPct(r.value), color }, { label: "90%区間", value: `${signedPct(r.low)}〜${signedPct(r.high)}` },
                    { label: "p値", value: r.p.toFixed(2) }] });
                  return (
                    <g key={r.label} tabIndex={0} onPointerMove={go} onFocus={go} onBlur={() => setTip(null)}
                      aria-label={`${r.group} ${r.label} ${signedPct(r.value)}、90%区間 ${signedPct(r.low)}から${signedPct(r.high)}、p値 ${r.p.toFixed(2)}`}>
                      <rect x={0} y={ry} width={w} height={row} fill="transparent" />
                      <text className="tick" x={left - 12} y={ry + 18} textAnchor="end">{r.label}</text>
                      <line x1={x(r.low)} x2={x(r.high)} y1={ry + 14} y2={ry + 14} stroke={color} strokeWidth={2} strokeLinecap="round" />
                      <circle cx={x(r.value)} cy={ry + 14} r={5} fill={color} className="ring" />
                      <text className="value" x={w} y={ry + 18} textAnchor="end">{signedPct(r.value)}</text>
                    </g>);
                })}
              </g>);
          })}
        </svg>)}
      <Tooltip tip={tip} width={w} />
    </div>
  );
}
