import { useState } from "react";
import { num } from "../lib/format";
import { linear, niceTicks, textWidth } from "../lib/scale";
import { type Tip, Tooltip, useWidth } from "./Figure";

export type Line = { name: string; color: string; values: (number | null)[]; dashed?: boolean };
export type Marker = { at: number; label: string };

export function Lines(p: { labels: string[]; lines: Line[]; markers?: Marker[]; unit: string; ariaLabel: string; height?: number; tickEvery?: number; format?: (v: number) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
    const fmt = p.format ?? ((v: number) => num(v));
  const vals = p.lines.flatMap((l) => l.values.filter((v): v is number => v !== null));
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(...vals, 1));
  const n = p.labels.length;
  const h = p.height ?? 300, M = { t: p.markers?.length ? 40 : 14, r: 14, b: 26, l: Math.max(...ticks.map((t) => textWidth(fmt(t)))) + 14 };
  const x = linear(0, Math.max(1, n - 1), M.l + 4, w - M.r), y = linear(ticks[0], ticks.at(-1)!, h - M.b, M.t);
  const every = p.tickEvery ?? Math.max(1, Math.ceil((Math.max(...p.labels.map(textWidth)) * 1.5 + 12) / Math.max(1, (w - M.l - M.r) / Math.max(1, n - 1))));
  const tip: Tip = at === null ? null : { x: x(at), y: 8, title: p.labels[at],
    rows: p.lines.map((l) => ({ label: l.name, color: l.color, value: l.values[at] === null ? "–" : `${fmt(l.values[at]!)}${p.unit}` })) };
  const path = (l: Line) => {
    let pen = false;
    return l.values.map((v, i) => { if (v === null) { pen = false; return ""; } const c = `${pen ? "L" : "M"}${x(i)},${y(v)}`; pen = true; return c; }).join("");
  };
  const move = (clientX: number, el: SVGSVGElement) => {
    const px = clientX - el.getBoundingClientRect().left;
    setAt(Math.max(0, Math.min(n - 1, Math.round(((px - x(0)) / (x(Math.max(1, n - 1)) - x(0))) * Math.max(1, n - 1)))));
  };
  return (
    <div className="plot" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={p.ariaLabel} tabIndex={0}
          onPointerMove={(e) => move(e.clientX, e.currentTarget)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
          onFocus={() => setAt((v) => v ?? n - 1)}
          onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((v) => Math.max(0, Math.min(n - 1, (v ?? n - 1) + d))); } }}>
          {ticks.map((t) => <g key={t}><line className={t === 0 ? "baseline" : "grid"} x1={M.l} x2={w - M.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={M.l - 8} y={y(t) + 4} textAnchor="end">{fmt(t)}</text></g>)}
          {p.labels.map((l, i) => (n - 1 - i) % every === 0 && <text key={i} className="tick" x={x(i)} y={h - 8} textAnchor={i === n - 1 ? "end" : "middle"}>{l}</text>)}
          {p.markers?.map((m, i) => <g key={m.label}><line className="marker" x1={x(m.at)} x2={x(m.at)} y1={M.t - 8 - (i % 2 ? 0 : 14)} y2={h - M.b} />
            <text className="tick" x={x(m.at) + 5} y={M.t - (i % 2 ? 4 : 18)}>{m.label}</text></g>)}
          {at !== null && <line className="crosshair" x1={x(at)} x2={x(at)} y1={M.t} y2={h - M.b} />}
          {p.lines.map((l) => <path key={l.name} d={path(l)} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={l.dashed ? "6 4" : undefined} />)}
          {p.lines.map((l) => { const i = at ?? l.values.findLastIndex((v) => v !== null); const v = l.values[i];
            return v === null || v === undefined ? null : <circle key={l.name} cx={x(i)} cy={y(v)} r={4.5} fill={l.color} className="ring" />; })}
        </svg>)}
      <Tooltip tip={tip} width={w} />
    </div>
  );
}
