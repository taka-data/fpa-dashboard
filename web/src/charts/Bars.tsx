import { useState } from "react";
import { num, signed } from "../lib/format";
import { linear, niceTicks } from "../lib/scale";
import { type Tip, Tooltip, useWidth } from "./Figure";

const M = { t: 22, r: 8, b: 26, l: 52 };

/** 片側だけ角を丸めた棒（基準線側は直角） */
export function barPath(x: number, w: number, y0: number, y1: number, r = 4): string {
  const h = Math.abs(y1 - y0), k = Math.min(r, h, w / 2), s = y1 < y0 ? 1 : -1;
  return `M${x},${y0}V${y1 + s * k}Q${x},${y1} ${x + k},${y1}H${x + w - k}Q${x + w},${y1} ${x + w},${y1 + s * k}V${y0}Z`;
}

/** 正負に積み上がる棒。series が1本なら単純な棒グラフになる。ticks は横軸だけの短い表記（2段）。 */
export function Bars(p: {
  labels: string[]; series: { name: string; color: string; values: number[] }[]; total?: string; unit: string;
  labelAt?: number[]; height?: number; digits?: number; ticks?: [string, string?][]; ariaLabel: string; selected?: number; onSelect?: (i: number) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const [hover, setHover] = useState<number | null>(null);
  const h = p.height ?? 280, d = p.digits ?? 0;
  const totals = p.labels.map((_, i) => p.series.reduce((a, s) => a + s.values[i], 0));
  const pos = p.labels.map((_, i) => p.series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
  const neg = p.labels.map((_, i) => p.series.reduce((a, s) => a + Math.min(0, s.values[i]), 0));
  const ticks = niceTicks(Math.min(...neg), Math.max(...pos));
  const foot = M.b + (p.ticks ? 14 : 0), y = linear(ticks[0], ticks.at(-1)!, h - foot, M.t);
  const band = (w - M.l - M.r) / p.labels.length;
  const bw = Math.min(24, band * 0.62);
  const show = (i: number) => {
    setHover(i);
    setTip({ x: M.l + band * (i + 0.5), y: 8, title: p.labels[i], rows: [
      ...(p.total ? [{ label: p.total, value: `${num(totals[i], d)}${p.unit}` }] : []),
      ...p.series.map((s) => ({ label: s.name, value: `${num(s.values[i], d)}${p.unit}`, color: s.color }))] });
  };
  const hide = () => { setHover(null); setTip(null); };
  return (
    <div className="plot" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={p.ariaLabel} onPointerLeave={hide}>
          {ticks.map((t) => <g key={t}><line className={t === 0 ? "baseline" : "grid"} x1={M.l} x2={w - M.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={M.l - 8} y={y(t) + 4} textAnchor="end">{num(t)}</text></g>)}
          {p.labels.map((l, i) => {
            const x = M.l + band * i + (band - bw) / 2;
            let up = 0, down = 0;
            return (
              <g key={l} opacity={(hover ?? p.selected ?? i) === i ? 1 : 0.55} tabIndex={0} aria-label={`${l} ${num(totals[i], d)}${p.unit}`} role={p.onSelect && "button"} aria-pressed={p.onSelect && p.selected === i} style={p.onSelect && { cursor: "pointer" }}
                onClick={() => p.onSelect?.(i)} onKeyDown={(e) => { if (p.onSelect && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); p.onSelect(i); } }}
                onPointerMove={() => show(i)} onFocus={() => show(i)} onBlur={hide}>
                <rect x={M.l + band * i} y={M.t} width={band} height={h - M.t - foot} fill="transparent" />
                {p.series.map((s) => {
                  const v = s.values[i];
                  if (!v) return null;
                  const from = v > 0 ? up : down;
                  if (v > 0) up += v; else down += v;
                  const gap = from === 0 ? 0 : v > 0 ? -2 : 2;
                  // 小さすぎる値も「無い」と誤解されないよう 2px は描く（積み上げの途中では隣の区切りと重なるため省く）
                  if (Math.abs(y(from + v) - y(from)) < 2.5) return from ? null : <rect key={s.name} x={x} y={v > 0 ? y(0) - 2 : y(0)} width={bw} height={2} fill={s.color} />;
                  return <path key={s.name} d={barPath(x, bw, y(from) + gap, y(from + v))} fill={s.color} />;
                })}
                {p.total && p.series.length > 1 && <circle cx={x + bw / 2} cy={y(totals[i])} r={5} className="total-dot" />}
                {p.labelAt?.includes(i) && <text className="value" x={x + bw / 2} textAnchor="middle"
                  y={totals[i] >= 0 || p.series.length > 1 ? y(pos[i]) - 7 : y(neg[i]) + 15}>{num(totals[i], d)}</text>}
                <text className="tick" x={M.l + band * (i + 0.5)} y={h - foot + 18} textAnchor="middle">{p.ticks ? p.ticks[i][0] : l}
                  {p.ticks?.[i][1] && <tspan x={M.l + band * (i + 0.5)} dy={15}>{p.ticks[i][1]}</tspan>}</text>
              </g>);
          })}
        </svg>)}
      <Tooltip tip={tip} width={w} />
    </div>
  );
}

/** 横軸に収まらない項目名の折り返し位置。機械的に切ると「インフレ/ーション」のようになるため指定する */
const WRAP: Record<string, string[]> = {
  販売パフォーマンス: ["販売", "パフォーマンス"], モノづくりコスト: ["モノづくり", "コスト"], インフレーション: ["インフレ"],
  "価格・販売費用": ["価格・", "販売費用"], 一過性の剥落: ["一過性の", "剥落"],
};
const axisLines = (name: string, band: number): string[] => (name.length * 12 > band - 6 ? WRAP[name] ?? [name] : [name]);

export type Step = { name: string; value: number; kind?: string };
export function WaterfallChart(p: { start: { label: string; value: number }; steps: Step[]; endLabel: string; unit: string; digits?: number; height?: number; ariaLabel: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip>(null);
  const [hover, setHover] = useState<number | null>(null);
  const d = p.digits ?? 0;
  let run = p.start.value;
  const bars = [{ name: p.start.label, from: 0, to: run, total: true }];
  for (const s of p.steps) { bars.push({ name: s.name, from: run, to: run + s.value, total: false }); run += s.value; }
  bars.push({ name: p.endLabel, from: 0, to: run, total: true });
  const all = bars.flatMap((b) => [b.from, b.to]);
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const color = (b: (typeof bars)[number]) => b.total ? "var(--ink-bar)" : b.to >= b.from ? "var(--pos)" : "var(--neg)";
  const text = (b: (typeof bars)[number]) => b.total ? num(b.to, d) : signed(b.to - b.from, d);
  const tipFor = (i: number, x: number, y: number) => {
    const b = bars[i];
    setHover(i);
    setTip({ x, y, title: b.name, rows: [{ label: b.total ? "営業利益" : "影響額", value: `${text(b)}${p.unit}`, color: color(b) },
      ...(b.total ? [] : [{ label: "ここまでの累計", value: `${num(b.to, d)}${p.unit}` }])] });
  };
  const hide = () => { setTip(null); setHover(null); };
  // 狭い画面では項目名が重なるため横向きにする
  const row = 30, narrow = w < 640;
  const h = narrow ? bars.length * row + 26 : p.height ?? 330;
  const left = narrow ? 116 : 52, right = narrow ? 52 : 8;
  const v = narrow ? linear(ticks[0], ticks.at(-1)!, left, w - right) : linear(ticks[0], ticks.at(-1)!, h - 44, 24);
  const band = (w - left - right) / bars.length, bw = Math.min(24, band * 0.6);
  return (
    <div className="plot" ref={ref}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label={p.ariaLabel} onPointerLeave={hide}>
          {narrow ? <line className="baseline" x1={v(0)} x2={v(0)} y1={0} y2={h - 20} />
            : ticks.map((t) => <g key={t}><line className={t === 0 ? "baseline" : "grid"} x1={left} x2={w - right} y1={v(t)} y2={v(t)} />
              <text className="tick" x={left - 8} y={v(t) + 4} textAnchor="end">{num(t)}</text></g>)}
          {bars.map((b, i) => {
            const lo = Math.min(b.from, b.to), hi = Math.max(b.from, b.to);
            const common = { tabIndex: 0, "aria-label": `${b.name} ${text(b)}${p.unit}`, opacity: hover === null || hover === i ? 1 : 0.55, onBlur: hide };
            if (narrow) {
              const y = i * row, go = () => tipFor(i, v(hi), y);
              return (
                <g key={i} {...common} onPointerMove={go} onFocus={go}>
                  <rect x={0} y={y} width={w} height={row} fill="transparent" />
                  <text className="tick" x={left - 10} y={y + 19} textAnchor="end">{b.name}</text>
                  <rect x={v(lo)} y={y + 7} width={Math.max(2, v(hi) - v(lo))} height={16} rx={b.total ? 0 : 2} fill={color(b)} />
                  <text className="value" x={v(hi) + 6} y={y + 19}>{text(b)}</text>
                </g>);
            }
            const x = left + band * i + (band - bw) / 2, go = () => tipFor(i, x + bw / 2, 8);
            const next = bars[i + 1];
            return (
              <g key={i} {...common} onPointerMove={go} onFocus={go}>
                <rect x={left + band * i} y={0} width={band} height={h} fill="transparent" />
                {b.total ? <path d={barPath(x, bw, v(0), v(b.to))} fill={color(b)} />
                  : <rect x={x} y={v(hi)} width={bw} height={Math.max(2, v(lo) - v(hi))} rx={2} fill={color(b)} />}
                {next && <line className="connector" x1={x + bw} x2={x + band} y1={v(b.to)} y2={v(b.to)} />}
                <text className="value" x={x + bw / 2} y={v(hi) - 7} textAnchor="middle">{text(b)}</text>
                <text className="tick" x={left + band * (i + 0.5)} y={h - 22} textAnchor="middle">
                  {axisLines(b.name, band).map((t, j) => <tspan key={j} x={left + band * (i + 0.5)} dy={j * 14}>{t}</tspan>)}</text>
              </g>);
          })}
        </svg>)}
      <Tooltip tip={tip} width={w} />
    </div>
  );
}
