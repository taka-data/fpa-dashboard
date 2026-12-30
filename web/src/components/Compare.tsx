import type { ReactNode } from "react";
import { type Evidence, EvidenceTag } from "../charts/Figure";
import { points, rate, type Row } from "../lib/capital";
import type { SourceRef } from "../lib/cockpit";
import { num } from "../lib/format";
import { useSource } from "./Source";

/** ROIC の棒に、WACC の位置を縦線で重ねる。目盛りの幅は表の中でそろえる */
function Plot({ r, lo, hi }: { r: Row; lo: number; hi: number }) {
  const x = (v: number) => ((v - lo) / (hi - lo)) * 100;
  return (
    <span className="spread-plot" aria-hidden="true">
      <i className="zero" style={{ left: `${x(0)}%` }} />
      {r.roic !== null && <i className="roic" style={{ left: `${x(Math.min(0, r.roic))}%`, width: `${x(Math.abs(r.roic) + lo)}%` }} />}
      {r.wacc !== null && <i className="wacc" style={{ left: `${x(r.wacc)}%` }} />}
    </span>);
}

export function Compare({ title, kind, note, rows, sources, head = "区分", children }: { title: string; kind: Evidence; note?: ReactNode; rows: Row[]; sources: SourceRef[]; head?: string; children?: ReactNode }) {
  const open = useSource();
  const all = rows.flatMap((r) => [r.roic ?? 0, r.wacc ?? 0]), min = Math.min(0, ...all), max = Math.max(0, ...all), pad = (max - min) * 0.03;
  return (
    <div className="figure compare-roic">
      <div className="figure-head"><h3>{title} <EvidenceTag kind={kind} /></h3><button type="button" className="go" onClick={() => open(sources)}>計算式と出典 <span aria-hidden="true">↗</span></button></div>
      {note && <p className="figure-note">{note}</p>}
      <ul className="legend wide"><li><span className="key" style={{ color: "var(--ink-bar)" }} />ROIC</li><li><span className="key wacc-key" />WACC</li></ul>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={title}>
        <table><thead><tr><th scope="col">{head}</th><th className="wide" aria-hidden="true" /><th scope="col" className="num">ROIC</th><th scope="col" className="num">WACC</th><th scope="col" className="num">差</th><th scope="col" className="num">経済利益<small>億円</small></th></tr></thead>
          <tbody>{rows.map((r) => {
            const gap = r.roic !== null && r.wacc !== null ? r.roic - r.wacc : null;
            return (
              <tr key={r.name}><th scope="row">{r.name}{r.sub && <small>{r.sub}</small>}</th><td className="wide num plot-col"><Plot r={r} lo={min - pad} hi={max + pad} /></td>
                <td className="num">{rate(r.roic)}</td><td className="num">{r.wacc === null ? "—" : rate(r.wacc)}</td>
                <td className="num delta" data-up={gap === null ? undefined : gap >= 0}>{gap === null ? "—" : points(gap)}</td>
                <td className="num">{r.eva === null || r.eva === undefined ? "—" : num(r.eva / 100)}</td></tr>);
          })}</tbody></table></div>
      {children}
    </div>
  );
}
