import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lines } from "../charts/Lines";
import { Figure } from "../charts/Figure";
import { type Cell, query, type Result, TABLES } from "../lib/db";
import { num } from "../lib/format";

const MEASURES = { sales: "小売販売", production: "生産", exports: "日本からの輸出" } as const;
type Measure = keyof typeof MEASURES;
const JA: Record<string, string> = {
  Total: "世界計", "Japan Total": "日本", Japan: "日本", US: "米国", Canada: "カナダ", Mexico: "メキシコ", Europe: "欧州", China: "中国",
  Others: "その他", UK: "英国", Spain: "スペイン", "North America": "北米", "Middle East": "中東",
};
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
const PRESETS: [string, string][] = [
  ["米国の車種別、前年同期比", `-- 2026年4〜11月と前年同期を比べる
SELECT model,
       sum(units) FILTER (WHERE month BETWEEN '2026-04-01' AND '2026-11-01') AS fy26,
       sum(units) FILTER (WHERE month BETWEEN '2025-04-01' AND '2025-11-01') AS fy25,
       round(100.0 * fy26 / nullif(fy25, 0) - 100, 1) AS yoy_pct
FROM us_models
WHERE NOT is_subtotal
GROUP BY model
HAVING fy26 + fy25 > 1000
ORDER BY fy26 DESC;`],
  ["日本からの仕向国別輸出", `SELECT area, country,
       sum(units) FILTER (WHERE fiscal_year = 2024) AS fy24,
       sum(units) FILTER (WHERE fiscal_year = 2025) AS fy25,
       round(100.0 * fy25 / nullif(fy24, 0) - 100, 1) AS yoy_pct
FROM exports_by_country
WHERE period = 'FY' AND NOT is_total
GROUP BY ALL
ORDER BY fy25 DESC;`],
  ["国別のWACCと販売金融のROIC", `-- 自動車の国別の利益は未開示のため、ROICがあるのは販売金融だけ
SELECT region, country, units, rating,
       round(100 * wacc_usd, 1) AS auto_wacc_usd_pct,
       round(100 * wacc_local, 1) AS auto_wacc_local_pct,
       round(100 * fin_roic, 1) AS finance_roic_pct,
       round(100 * fin_wacc, 1) AS finance_wacc_pct
FROM wacc_countries
ORDER BY auto_wacc_usd_pct DESC;`],
  ["改定幅が大きかった月次実績", `SELECT measure, region, month, first_units, units,
       round(100.0 * units / first_units - 100, 1) AS revised_pct
FROM monthly_revisions
WHERE first_units > 1000
ORDER BY abs(revised_pct) DESC
LIMIT 20;`],
  ["研究開発費と設備投資の対売上比", `SELECT fiscal_year,
       round(100 * max(value) FILTER (WHERE metric = 'rnd') / max(value) FILTER (WHERE metric = 'net_sales'), 2) AS rnd_pct,
       round(100 * max(value) FILTER (WHERE metric = 'capex') / max(value) FILTER (WHERE metric = 'net_sales'), 2) AS capex_pct
FROM financials
WHERE period = 'FY' AND segment = '連結'
GROUP BY fiscal_year
ORDER BY fiscal_year;`],
];

const show = (v: Cell, numeric: boolean, col: string) =>
  v === null ? "–" : numeric && typeof v === "number" ? (/year/.test(col) ? String(v) : v.toLocaleString("ja-JP", { maximumFractionDigits: 4 })) : String(v);

function toCsv(r: Result): string {
  const esc = (v: Cell) => { const t = v === null ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t; };
  return [r.columns, ...r.rows].map((row) => row.map(esc).join(",")).join("\n");
}

function Trend() {
  const [measure, setMeasure] = useState<Measure>("sales");
  const [picked, setPicked] = useState<Record<Measure, string[]>>({ sales: ["US", "China", "Japan Total"], production: ["Japan", "US", "Mexico"], exports: ["North America", "Middle East", "Europe"] });
  const [regions, setRegions] = useState<string[]>([]);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let live = true;
    setBusy(true);
    const skip = "('Overseas Total','Japan Registered','Japan Mini','US Nissan','US Infiniti')";
    query(`SELECT region, month, sum(units) OVER (PARTITION BY region ORDER BY month ROWS 11 PRECEDING) AS ttm
           FROM monthly WHERE measure = '${measure}' AND region NOT IN ${skip}
           QUALIFY row_number() OVER (PARTITION BY region ORDER BY month) >= 12 ORDER BY region, month`)
      .then((r) => { if (live) { setData(r); setRegions([...new Set(r.rows.map((x) => String(x[0])))]); setError(null); } }, (e: Error) => live && setError(e.message))
      .finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [measure]);
  const sel = picked[measure];
  const months = useMemo(() => [...new Set((data?.rows ?? []).map((r) => String(r[1])))].sort(), [data]);
  const lines = useMemo(() => sel.map((r, i) => {
    const m = new Map((data?.rows ?? []).filter((x) => x[0] === r).map((x) => [String(x[1]), Number(x[2])]));
    return { name: JA[r] ?? r, color: COLORS[i], values: months.map((k) => m.get(k) ?? null) };
  }), [data, months, sel]);
  const pick = (i: number, r: string) => setPicked({ ...picked, [measure]: sel.map((v, j) => (j === i ? r : v)) });
  const labels = months.map((m) => `${m.slice(2, 4)}年${Number(m.slice(5, 7))}月`);
  if (error) return <p className="alert">DuckDBを起動できませんでした。{error}</p>;
  return (
    <>
      <div className="filters">
        <label>指標<select value={measure} onChange={(e) => setMeasure(e.target.value as Measure)}>{Object.entries(MEASURES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {sel.map((v, i) => <label key={i}>地域{i + 1}<select value={v} onChange={(e) => pick(i, e.target.value)}>{(regions.length ? regions : [v]).map((r) => <option key={r} value={r} disabled={r !== v && sel.includes(r)}>{JA[r] ?? r}</option>)}</select></label>)}
      </div>
      {!data ? <p className="loading">DuckDBを読み込んでいます（初回のみ、数秒かかります）</p> : (
        <div style={{ opacity: busy ? 0.5 : 1 }}>
          <Figure title={`${MEASURES[measure]}の推移（直近12か月の合計）`} evidence="実績" source="日産「販売・生産・輸出実績」月次"
            legend={lines.map((l) => ({ label: l.name, color: l.color, shape: "line" as const }))}
            table={{ columns: ["月", ...lines.map((l) => `${l.name}（台）`)], rows: months.map((_, i) => [labels[i], ...lines.map((l) => l.values[i] === null ? "–" : num(l.values[i]!))]).reverse() }}>
            <Lines labels={labels} lines={lines} unit="台" ariaLabel={`${MEASURES[measure]}の12か月合計`} format={(v) => num(v)} />
          </Figure>
        </div>)}
    </>
  );
}

function Console() {
  const [sql, setSql] = useState(PRESETS[0][1]);
  const [res, setRes] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const run = useCallback(async (text: string) => {
    const id = ++latest.current;
    setBusy(true);
    try { const r = await query(text); if (id === latest.current) { setRes(r); setError(null); } }
    catch (e) { if (id === latest.current) { setError((e as Error).message); setRes(null); } }
    finally { if (id === latest.current) setBusy(false); }
  }, []);
  const download = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff" + toCsv(res!)], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "result.csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="card">
      <h2>SQLで調べる</h2>
      <p>このサイトの全データに、DuckDBのSQLで問い合わせられます。SQLもデータも、処理はブラウザの中だけで行います。</p>
      <div className="presets"><span>例</span>{PRESETS.map(([l, q]) => <button key={l} type="button" onClick={() => { setSql(q); void run(q); }}>{l}</button>)}</div>
      <textarea aria-label="SQL" spellCheck={false} rows={11} value={sql} onChange={(e) => setSql(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void run(sql); } }} />
      <div className="actions"><button type="button" className="primary" disabled={busy} onClick={() => void run(sql)}>{busy ? "実行中" : "実行"}</button>
        <span className="small">⌘またはCtrl + Enterでも実行できます</span>
        {res && <button type="button" className="link" onClick={download}>CSVで保存</button>}</div>
      {error && <p className="alert">{error}</p>}
      {res && (
        <>
          <p className="small">{num(res.rows.length)}行、{num(res.ms)}ミリ秒{res.rows.length > 500 && "（先頭500行を表示）"}</p>
          <div className="table-scroll tall" tabIndex={0} role="region" aria-label="実行結果"><table><thead><tr>{res.columns.map((c, i) => <th key={i} className={res.numeric[i] ? "num" : ""}>{c}</th>)}</tr></thead>
            <tbody>{res.rows.slice(0, 500).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={res.numeric[j] ? "num" : ""}>{show(v, res.numeric[j], res.columns[j])}</td>)}</tr>)}</tbody></table></div>
        </>)}
      <h3>使えるテーブル</h3>
      <ul className="tables">{Object.entries(TABLES).map(([t, d]) => <li key={t}><button type="button" className="link mono" onClick={() => { const q = `SELECT * FROM ${t} LIMIT 100;`; setSql(q); void run(q); }}>{t}</button> {d}</li>)}</ul>
    </section>
  );
}

export default function Explorer() {
  return (
    <>
      <section className="card"><h2>月次の台数を地域ごとに比べる</h2><Trend /></section>
      <Console />
    </>
  );
}
