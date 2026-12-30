import { Bars } from "../charts/Bars";
import { EvidenceTag, Figure, useWidth } from "../charts/Figure";
import { Missing } from "../components/Actions";
import { useSource } from "../components/Source";
import { points, rate } from "../lib/capital";
import { destName, exportLines, exportTotal, type Line, periodName, prevName, QUARTERS, SHEET_DOC, type SourceRef, volume, waterfallFor } from "../lib/cockpit";
import type { Summary } from "../lib/data";
import { day, num, signed, signedPct } from "../lib/format";
import { href, setView, type View } from "../lib/view";

const ROW = 40, MAX = 26;
/** 仕向地別の連結売上台数と国が一致する輸出先だけを並べる */
const SAME: Record<string, string> = { "North America/U.S.": "米国", "North America/Canada": "カナダ", "Mid & South America/Mexico": "メキシコ" };
const change = (a: number, b: number) => (b ? signedPct(a / b - 1, 1) : "—");

function FlowMap({ s, v, rows, dest }: { s: Summary; v: View; rows: Line[]; dest: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const c = s.cockpit, k = MAX / rows[0].cur, h = rows.length * ROW, sum = rows.reduce((a, r) => a + r.cur, 0);
  const jp = volume(c.production, "日本", v.fy, v.period), total = exportTotal(c, v.fy, v.period)!;
  let y = (h - sum * k) / 2;
  const paths = rows.map((r, i) => { const t = Math.max(1, r.cur * k), y0 = y + t / 2, y1 = i * ROW + ROW / 2; y += r.cur * k; return { r, t, d: `M0,${y0}C${w * 0.5},${y0} ${w * 0.5},${y1} ${w},${y1}` }; });
  return (
    <div className="map">
      <div className="map-head"><span>生産・輸出元</span><span /><span>輸入・販売先</span><span className="num">輸出台数</span><span className="num">前年比</span><span className="num">現地の連結売上</span></div>
      <div className="map-body">
        <div className="origin"><strong>日本</strong>{jp && <span>生産 {num(jp.units)} 台</span>}<span>輸出 {num(total)} 台</span></div>
        <div className="links" ref={ref} aria-hidden="true">{w > 0 && <svg width={w} height={h}>{paths.map((p) => <path key={p.r.name} d={p.d} fill="none" strokeWidth={p.t} data-on={p.r.name === dest} />)}</svg>}</div>
        <ul>{rows.map((r) => {
          const m = SAME[r.name] && volume(c.market_sales, SAME[r.name], v.fy, v.period);
          return <li key={r.name}><button type="button" aria-pressed={r.name === dest} onClick={() => setView({ dest: r.name })}>
            <span>{destName(r.name)}{r.name === dest && <span aria-hidden="true"> ›</span>}</span><span className="num">{num(r.cur)} 台</span><span className="num delta" data-up={r.delta >= 0}>{change(r.cur, r.prev)}</span>
            <span className="num muted">{m ? `${num(m.units)} 台` : "—"}</span></button></li>; })}</ul>
      </div>
    </div>
  );
}

function Detail({ s, v, row }: { s: Summary; v: View; row: Line }) {
  const open = useSource(), c = s.cockpit, us = row.name === "North America/U.S.", w = waterfallFor(s, v), t = w?.drivers.find((d) => d.name === "関税")?.value;
  const src: SourceRef = { title: `日本からの輸出台数（${destName(row.name)}向け）`, doc: `${SHEET_DOC}（${c.docs.sheet}）`, loc: `NML Export Volume ${row.loc}`, period: `${periodName(v.fy, v.period)}、${periodName(v.fy - 1, v.period)}`, unit: "台", kind: "実績", formula: "前年差 = 当期 − 前期", note: "国と地域は日本自動車工業会の区分" };
  const k = s.capital.countries.find((r) => r.country === destName(row.name)), jp = s.capital.countries[0];
  const q = QUARTERS.map((x) => ({ ...x, units: volume(c.exports, row.name, x.fy, x.period)?.units ?? 0 }));
  return (
    <aside className="card detail" aria-label="選択した商流">
      <h2>日本 → {destName(row.name)}</h2>
      <p className="big">{num(row.cur)}<small> 台</small></p>
      <p>{prevName(v.period)} {num(row.prev)}台、差 {signed(row.delta)}台（{change(row.cur, row.prev)}） <EvidenceTag kind="実績" /></p>
      <p className="foot-links"><button type="button" className="go" onClick={() => open([src])}>根拠 <span aria-hidden="true">↗</span></button><a className="go" href={href("genie", { ask: us ? "tariffRoute" : "exportOut" })}>Genieに引き継ぐ <span aria-hidden="true">→</span></a></p>
      <Figure title="四半期の輸出台数" evidence="実績" source={`台数データシート（${c.docs.sheet}）`} table={{ columns: ["四半期", "台"], rows: q.map((r) => [r.label, num(r.units)]) }}>
        <Bars labels={q.map((r) => r.label)} unit="台" ticks={q.map((r) => r.tick)} height={165} ariaLabel="四半期の輸出台数" series={[{ name: "輸出台数", color: "var(--ink-bar)", values: q.map((r) => r.units) }]} /></Figure>
      <h3>確認できること</h3>
      <dl className="known">
        <div><dt>対象</dt><dd>完成車の輸出台数</dd></div>
        {us && s.facts.tariff_dates.map((d) => <div key={d.date}><dt>{day(d.date)}</dt><dd><a href={d.source}>{d.label}</a></dd></div>)}
        <div><dt>未取得</dt><dd>部品の輸出、課税価格、輸送費、決済通貨、製造費の通貨、為替ヘッジ</dd></div>
      </dl>
      {us && t !== undefined && <><h3>関税が利益に効く経路</h3><p>連結への影響は{signed(t)}億円です（会社説明）。この商流に帰属する額は未開示です。</p></>}
      <h3>国別リスクが資本コストに効く経路</h3>
      {k ? <><dl className="known">
        <div><dt>WACC</dt><dd>{rate(k.wacc_usd)}（自動車、米ドル建て、2026年3月末） <EvidenceTag kind="試算" /></dd></div>
        <div><dt>日本との差</dt><dd>{points(k.wacc_usd - jp.wacc_usd)}（日本 {rate(jp.wacc_usd)}）</dd></div>
        <div><dt>国の上乗せ</dt><dd>信用スプレッド {rate(k.country_spread, 2)}（格付け {k.rating}）</dd></div></dl>
        <p>関税がWACCを何ポイント押し上げたかは計算していません。<a href={href("bi", { tab: "capital" })}>国別のWACCを見る</a></p></>
        : <p>この仕向先は、国別のリスクを1つに決められないため未算定です。</p>}
    </aside>
  );
}

/** 商流を追うのに必要な項目のうち、公開資料で観測できた範囲 */
const COVER: [string, string, boolean][] = [["輸出元", "日本", true], ["輸入先", "仕向国別（台数データシート）", true], ["数量", "完成車の台数", true], ["工場", "生産国別の台数まで。工場別は未取得", true], ["税率の適用期間", "米国の追加関税の3つの日付", true], ["最終販売国", "輸出車の最終販売国は未取得", false], ["原産国、部品の調達国", "未取得", false], ["取引通貨", "未取得", false], ["課税価格", "未取得", false], ["為替ヘッジ後の純額", "未取得", false]];
const Coverage = () => (
  <section className="card"><h2>観測できた範囲</h2><p>生産、輸出、連結売上、小売は、それぞれ別の数え方です。足したり引いたりして、ほかの国の台数を作ることはしていません。</p>
    <dl className="known cover">{COVER.map(([k, x, ok]) => <div key={k}><dt>{k}</dt><dd className={ok ? "" : "none"}>{x}</dd></div>)}</dl></section>
);

export function Flows({ s, v }: { s: Summary; v: View }) {
  const c = s.cockpit, open = useSource(), rows = exportLines(c, v.fy, v.period), row = rows?.find((r) => r.name === v.dest) ?? rows?.[0];
  const plants = ["米国", "メキシコ", "英国"].map((n) => ({ n, cur: volume(c.production, n, v.fy, v.period), prev: volume(c.production, n, v.fy - 1, v.period) }));
  const us = volume(c.market_sales, "米国", v.fy, v.period);
  const out = v.dir === "out";
  return (
    <>
      <div className="row-between"><h2>完成車の輸出</h2>
        <div className="segmented" role="group" aria-label="輸出の向き"><button type="button" aria-pressed={out} onClick={() => setView({ dir: "out" })}>日本からの輸出</button><button type="button" aria-pressed={!out} onClick={() => setView({ dir: "in" })}>日本への輸出</button></div></div>
      {!out ? (
        <section className="card missing"><h2>{v.dest in SAME ? `${destName(v.dest)} → 日本` : "海外 → 日本"}: 未取得</h2>
          <p>手元の資料は、日本からの輸出だけを収録しています。会社が開示していないという意味ではありません。逆方向の数字で代用することはしていません。</p></section>
      ) : !rows || !row ? <section className="card"><Missing what="この期間の国別の輸出台数" /></section> : (
        <div className="split">
          <div className="stack">
            <section className="card"><div className="card-head"><h2>日本からの完成車輸出</h2><span className="unit-note">線の太さは台数に比例・{periodName(v.fy, v.period)}</span></div>
              <FlowMap s={s} v={v} rows={rows} dest={row.name} />
              <p className="muted">現地の連結売上は、国が一致する米国（グアムを含む）、カナダ、メキシコだけを載せています。輸出と売上は時期がずれ、現地生産の車も売上に含まれます。</p></section>
            <section className="card"><div className="card-head"><h2>仕向国を確認できない生産</h2><button type="button" className="go" onClick={() => open([{ title: "生産台数と連結売上台数", doc: `${SHEET_DOC}（${c.docs.sheet}）`, loc: `Global Production Volume\n${plants.map((p) => `${p.n}: ${p.cur?.cell}`).join("\n")}${us ? `\nConsolidated Sales Volume\n米国（グアムを含む）: ${us.cell}` : ""}`, period: periodName(v.fy, v.period), unit: "台", kind: "実績", note: "メキシコは2工場の合計" }])}>出典 <span aria-hidden="true">↗</span></button></div>
              <dl className="plants">{plants.map((p) => p.cur && <div key={p.n}><dt>{p.n}生産</dt><dd>{num(p.cur.units)} 台</dd><dd className="muted">前年比 {p.prev ? change(p.cur.units, p.prev.units) : "—"}</dd></div>)}
                {us && <div className="apart"><dt>米国向け連結売上</dt><dd>{num(us.units)} 台</dd><dd className="muted">グアムを含む</dd></div>}</dl>
              <p className="muted">生産国ごとの販売先は、手元の資料にありません。米国の売上と生産の差は、メキシコなどからの輸入台数を示すものではありません。</p></section>
          </div>
          <Detail s={s} v={v} row={row} />
        </div>)}
      <Coverage />
    </>
  );
}
