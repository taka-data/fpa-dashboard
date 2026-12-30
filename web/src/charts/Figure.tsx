import { type ReactNode, useEffect, useId, useRef, useState } from "react";

export type Evidence = "実績" | "計算" | "会社説明" | "会社予想" | "試算" | "モデル推定";
const EVIDENCE_NOTE: Record<Evidence, string> = {
  実績: "会社の公表値", 計算: "公表値どうしの足し引きや割り算", 会社説明: "会社が示した増減要因。因果効果を示すものではない",
  会社予想: "会社が公表した見通し", 試算: "前提を置いた計算。前提が変われば結果も変わる", モデル推定: "比較対象と検定による推定。幅を持つ",
};
export function EvidenceTag({ kind }: { kind: Evidence }) {
  return <span className="evidence" data-kind={kind} title={EVIDENCE_NOTE[kind]}>{kind}</span>;
}

export type TableData = { columns: string[]; rows: (string | number)[][] };
export type LegendItem = { label: string; color: string; shape?: "rect" | "line" | "dot" | "dash" };

/** text: 2列目以降が数値ではなく文章のとき */
export function DataTable({ columns, rows, text = false }: TableData & { text?: boolean }) {
  const cls = text ? "" : "num";
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label="表">
      <table>
        <thead><tr>{columns.map((c, i) => <th key={i} className={i ? cls : ""}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => j ? <td key={j} className={cls}>{v}</td> : <th key={j} scope="row">{v}</th>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function Figure(p: {
  title: string; note?: ReactNode; evidence: Evidence; source: ReactNode; legend?: LegendItem[]; table: TableData; children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  return (
    <figure className="figure" aria-labelledby={id}>
      <div className="figure-head">
        <h3 id={id}>{p.title} <EvidenceTag kind={p.evidence} /></h3>
        <button type="button" className="link" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>{asTable ? "グラフで見る" : "表で見る"}</button>
      </div>
      {p.note && <p className="figure-note">{p.note}</p>}
      {asTable ? <DataTable {...p.table} /> : (
        <>
          {p.legend && <ul className="legend">{p.legend.map((l) => (
            <li key={l.label}><span className={`key ${l.shape ?? "rect"}`} style={{ color: l.color }} />{l.label}</li>))}</ul>}
          {p.children}
        </>
      )}
      <figcaption>出典: {p.source}</figcaption>
    </figure>
  );
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export type TipRow = { label: string; value: string; color?: string };
export type Tip = { x: number; y: number; title: string; rows: TipRow[] } | null;
export function Tooltip({ tip, width }: { tip: Tip; width: number }) {
  if (!tip) return null;
  const right = tip.x > width / 2;
  return (
    <div className="tooltip" role="status" style={{ top: tip.y, ...(right ? { right: width - tip.x + 12 } : { left: tip.x + 12 }) }}>
      <div className="tooltip-title">{tip.title}</div>
      {tip.rows.map((r) => (
        <div key={r.label} className="tooltip-row">
          {r.color && <span className="key line" style={{ color: r.color }} />}<strong>{r.value}</strong><span>{r.label}</span>
        </div>))}
    </div>
  );
}
