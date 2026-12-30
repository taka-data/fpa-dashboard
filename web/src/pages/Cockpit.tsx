import { type ReactNode, useState } from "react";
import { Bars, WaterfallChart } from "../charts/Bars";
import { type Evidence, EvidenceTag, Figure } from "../charts/Figure";
import { Go, Missing, NoPlan, useActions } from "../components/Actions";
import { Compare } from "../components/Compare";
import { useSource } from "../components/Source";
import { fromPriority } from "../lib/agenda";
import { rate, regionRows, regionSources, segment, segmentRows, segmentSources, waccSource } from "../lib/capital";
import { amount, BASIS, type Cockpit as Data, consolidated, elimination, HIST_DOC, type Line, lines, lineSource, money, periodName, prevName, QUARTERS, signedAmount, sortLines, type SourceRef, unitName, waterfallFor } from "../lib/cockpit";
import type { Measure, Summary } from "../lib/data";
import { day, num, signed } from "../lib/format";
import { MEASURES, months, monthlyYears, quarters, REGION_JA } from "../lib/monthly";
import { operatingProfit, planFrom, planLevers } from "../lib/scenario";
import { bp, conMargin, contribution, efficiency, frames, goalOf, priorities, SEG_NAME, segmentLines, segOp, segSales } from "../lib/status";
import { type AskId, type Axis, type Basis, here, href, type Region, setView, type Sort, SUBS, type View } from "../lib/view";
import { baseOf, DEMO, evaluate, gapOf, need } from "../lib/wacc";

const Cite = ({ refs, label = "根拠" }: { refs: SourceRef[]; label?: string }) => { const open = useSource(); return refs.length ? <button type="button" className="go" onClick={() => open(refs)}>{label} <span aria-hidden="true">↗</span></button> : null; };
const Ask = ({ patch, label = "質問" }: { patch: Partial<View>; label?: string }) => <a className="go" href={href("genie", patch)}>{label} <span aria-hidden="true">→</span></a>;

function Frames({ s, v }: { s: Summary; v: View }) {
  return (
    <section className="frames" aria-label="今期の状況">{frames(s, v, goalOf(v)).map((f) => (
      <div key={f.key} className="card frame" data-none={f.kind === "未取得"}>
        <h2>{f.title}</h2>
        <strong>{f.value}</strong>
        {f.judge && <p className="judge" data-bad={f.judge.bad}>{f.judge.text}</p>}
        {f.lines.map((l) => <p key={l}>{l}</p>)}
        <p className="frame-foot"><span className="evidence" data-kind={f.kind}>{f.kind}</span><span>{f.date}</span><Cite refs={f.sources} /></p>
      </div>))}</section>
  );
}

/** 未算定の理由と、埋めるのに必要な入力 */
function Shortage({ s, v }: { s: Summary; v: View }) {
  const cases = s.capital.auto_cases.map((r) => r.wacc), quarter = v.period !== "FY";
  const rows: string[][] = quarter ? [["四半期の投下資本", "決算短信の事業別貸借対照表", "経理", "通期の値を使う", "季節の偏りが入るため、年率に直した値は出さない"]]
    : [["当時のβと資本構成", "業種平均のβ（過去の版）、有価証券報告書", "財務", "2026年3月末の値を当てはめる", `いまの自動車は${rate(Math.min(...cases))}〜${rate(Math.max(...cases))}`],
      ["当時の国債利回り", "財務省、FRED", "財務", "2026年3月末の値を当てはめる", "未算定"], ...(segment(s.capital, "自動車", v.fy) ? [] : [["事業別の投下資本", "その年の決算短信", "経理", "なし", "未算定"]])];
  return (
    <>
      <h3>不足している入力</h3>
      <p>{v.fy === 2026 ? "2027年3月期は進行中で、上期の事業別の貸借対照表を取り込んでいません。" : quarter ? "資本効率は通期だけを計算しています。" : `WACCは2026年3月末の市場の値で計算しているため、${periodName(v.fy)}の値はありません。`}</p>
      <div className="table-scroll"><table><thead><tr>{["必要な入力", "取得元", "担当候補", "代わりの仮定", "推定の幅"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r[0]}><th scope="row">{r[0]}</th>{r.slice(1).map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody></table></div>
      <button type="button" className="outline" onClick={() => setView({ fy: 2025, period: "FY" })}>計算できる2026年3月期 通期に切り替える</button>
    </>
  );
}

function CapitalDetail({ s, v }: { s: Summary; v: View }) {
  const c = s.capital, demo = v.data === "demo", e = efficiency(s, v), b = baseOf(s, v), goal = goalOf(v), gap = gapOf(b, { kind: "spread", value: goal }), n = need(b, gap), fin = v.seg === "fin", r = demo ? null : segment(c, SEG_NAME[v.seg], v.fy);
  const rows: [string, string, string][] = demo ? [["税引後の利益（NOPAT）", money(DEMO.nopat, v.unit, 0), "例"], ["平均投下資本", money(DEMO.capital, v.unit, 0), "例"], ["Ke、Kd", `${rate(DEMO.ke, 2)}、${rate(DEMO.kd, 2)}`, "例"], ["負債の割合、税効果", `${rate(DEMO.w)}、${rate(DEMO.t)}`, "例"]]
    : fin && r ? [["当期純利益", money(r.net_income!, v.unit), "実績"], ["平均の株主資本", money(r.equity_avg!, v.unit), "期首と期末の平均"], ["ROE", rate(r.roe, 2), "当期純利益 ÷ 平均の株主資本"], ["Ke", rate(c.finance_wacc.ke, 2), "国債利回り + β × 株式リスクプレミアム"]]
    : r ? [["営業利益", money(r.op, v.unit), "開示値"], ["足し戻す支払利息", money(r.interest, v.unit), "販売金融の売上原価に入っている分"], ["税引後の利益（NOPAT）", money(r.nopat, v.unit), "赤字には税の軽減を見込まない"], ["平均投下資本", money(r.capital, v.unit), "（期首 + 期末）÷ 2"], ["投下資本 × WACC", r.required === null ? "未算定" : money(r.required, v.unit), "資本コストに見合う税引後の利益"]] : [];
  return (
    <section className="card panel">
      <div className="row-between"><h2>資本効率の計算明細</h2><button type="button" className="plain" onClick={() => setView({ panel: "" })}>閉じる</button></div>
      {e.spread === null ? <Shortage s={s} v={v} /> : (
        <div className="pair">
          <div><table className="detail-table"><caption>{e.year}</caption><tbody>{rows.map(([k, x, note]) => <tr key={k}><th scope="row">{k}<small>{note}</small></th><td className="num">{x}</td></tr>)}</tbody></table>
            {!demo && <Cite refs={segmentSources(c)} label="計算式と出典" />}</div>
          <div><h3>目標から逆算 <EvidenceTag kind="試算" /></h3>
            <p>{fin ? <>差は{bp(e.spread)}で、目標の{bp(goal)}を{e.spread >= goal ? "上回っています" : "下回っています"}。</> : gap === 0 ? <>目標の{bp(goal)}は達成しています。</> : <>{b.name}の差を{bp(goal)}にするには、<strong>{num(gap)}bp</strong>の改善が必要です。</>}</p>
            {!fin && gap > 0 && <ul className="needs"><li>借入金利だけなら −{num(n.kd!)}bp{n.belowFloor && <b className="bad">（制約違反。金利の下限を下回る）</b>}</li><li>株主資本コストだけなら −{num(n.ke!)}bp{n.keAfter! < 0 && <b className="bad">（制約違反。マイナスになる）</b>}</li><li>税引後の利益だけなら +{money(n.nopat, v.unit, 0)}</li></ul>}
            {v.seg === "all" && !demo && <p className="small">連結は事業ごとに資本構成が違うため、自動車事業で逆算しています。</p>}
            <a className="outline" href={here({ sim: "wacc" })}>施策に置き換えて比べる</a></div>
        </div>)}
      {!demo && e.spread !== null && <><div className="pair wide-pair"><Compare title="事業別" kind="試算" rows={segmentRows(c)} sources={segmentSources(c)} head="事業" /><Compare title="自動車の地域別" kind="試算" rows={regionRows(c)} sources={regionSources(c)} head="地域" /></div>
        <p className="small">地域別の投下資本は開示されていません。有形固定資産に、売上高の比で配分した運転資本を足した試算で、事業別とは分母が違います。</p>
        <Go page="bi" patch={{ tab: "capital" }}>国別・会社別と、計算の前提を見る</Go></>}
    </section>
  );
}

function Efficiency({ s, v }: { s: Summary; v: View }) {
  const e = efficiency(s, v), on = v.panel === "capital", cells: [string, string, boolean][] = [[e.labels[0], e.ret === null ? "未算定" : rate(e.ret, 2), false], [e.labels[1], e.cost === null ? "未算定" : rate(e.cost, 2), false], [e.labels[2], e.spread === null ? "未算定" : bp(e.spread), e.spread !== null && e.spread < 0], [e.labels[3], e.eva === null ? "未算定" : money(e.eva, v.unit, 0), e.eva !== null && e.eva < 0]];
  return (
    <>
      <section className="card efficiency" aria-label="資本効率">
        <div className="row-between"><h2>資本効率　<small>{SEG_NAME[v.seg]}、{e.year}</small> <EvidenceTag kind="試算" /></h2><span className="small">{e.note}</span></div>
        <div className="eff-row">{cells.map(([k, x, bad]) => <button key={k} type="button" aria-expanded={on} onClick={() => setView({ panel: on ? "" : "capital" })}><span>{k}</span><strong data-none={x === "未算定"}>{x}</strong>{bad ? <em className="bad">{k.startsWith("差") ? "資本コスト未達" : "マイナス"}</em> : <em>{x === "未算定" ? "不足している入力を見る" : "計算明細"}</em>}</button>)}</div>
      </section>
      {on && <CapitalDetail s={s} v={v} />}
    </>
  );
}

function Priorities({ s, v }: { s: Summary; v: View }) {
  const { add } = useActions();
  return (
    <section className="card">
      <div className="card-head"><h2>優先して確認する事項</h2><span className="small">公開資料から選んだ例です。会社の実際の指示ではありません。</span></div>
      <div className="table-scroll"><table className="stack priorities"><thead><tr>{["判断事項", "影響幅", "担当候補", "期限", "根拠の状態", "次の操作"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{priorities(s).map((p) => (
          <tr key={p.id}><th scope="row">{p.matter}</th><td data-label="影響幅"><b>{p.impact}</b> <EvidenceTag kind={p.kind} /><small>{p.impactNote}</small></td><td data-label="担当候補">{p.owner}</td><td data-label="期限" className="none">未設定</td>
            <td data-label="根拠の状態"><span className="state" data-state="wait">{p.state}</span><small>{p.why}</small></td>
            <td className="ops"><Ask patch={{ ...p.ask, fy: 2025, period: "FY", data: "public" }} label="Genieで確認" /><button type="button" className="outline" onClick={() => add(fromPriority(s, p))}>調査依頼を作る</button></td></tr>))}</tbody></table></div>
      {v.fy !== 2025 && <p className="small">金額は2026年3月期 通期の値です。</p>}
    </section>
  );
}

const REGIONS_OF: Record<Measure, string[]> = { sales: ["Total", "Japan Total", "US", "Canada", "Mexico", "Europe", "China", "Others"], production: ["Total", "Japan", "US", "Mexico", "UK", "China", "Others"], exports: ["Total", "North America", "Europe", "Middle East", "Others"] };
type What = Measure | "op" | "sales_yen";
function Monthly({ s, v }: { s: Summary; v: View }) {
  const [what, setWhat] = useState<What>("sales"), [region, setRegion] = useState("Total");
  const years = monthlyYears(s), fy = years.includes(v.fy) ? v.fy : years[0], unit = what === "op" || what === "sales_yen";
  const rows = unit ? quarters(s, what === "op" ? "op" : "sales", v.seg, v.fy) : months(s, what, region, fy), show = (x: number | null) => (x === null ? "—" : num(x, unit ? 1 : 0)), closed = rows.some((r) => r.fixed !== null);
  const src: SourceRef = unit ? { title: `${SEG_NAME[v.seg]}の四半期実績`, doc: `${HIST_DOC}（${s.cockpit.docs.hist}）`, loc: "連結損益計算書、事業別", period: periodName(v.fy), unit: "億円", kind: "実績" }
    : { title: `${REGION_JA[region]}の${MEASURES[what]}`, doc: "日産「販売・生産・輸出実績」月次", loc: "地域別の月次の表", period: periodName(fy), unit: "台", kind: "実績", url: "https://www.nissan-global.com/JP/IR/PERFORMANCE/RESULT/", note: "同じ月の値が後の資料で改定された場合は、最も新しい資料の値を採用する" };
  const patch: Partial<View> = unit ? { ask: "black" } : what === "exports" ? { ask: "exportOut", fy: 2025, period: "FY" } : { ask: "shift", fy: 2025, period: "FY" };
  return (
    <>
      <div className="filters">
        <label>指標<select value={what} onChange={(e) => { setWhat(e.target.value as What); setRegion("Total"); }}>{Object.entries(MEASURES).map(([k, l]) => <option key={k} value={k}>{l}（月次）</option>)}<option value="op">営業利益（四半期）</option><option value="sales_yen">売上高（四半期）</option></select></label>
        {!unit && <label>地域<select value={region} onChange={(e) => setRegion(e.target.value)}>{REGIONS_OF[what].map((r) => <option key={r} value={r}>{REGION_JA[r]}</option>)}</select></label>}
      </div>
      {!unit && fy !== v.fy && <p className="notice">{periodName(v.fy)}の月次は表示していません。{periodName(fy)}を表示しています。</p>}
      {rows.length === 0 ? <Missing what="この期間の四半期の金額" /> : <>
        <div className="table-scroll tall"><table><caption>{unit ? `${SEG_NAME[v.seg]}、${periodName(v.fy)}、億円` : `${REGION_JA[region]}、${periodName(fy)}、台`}</caption><thead><tr><th scope="col">{unit ? "四半期" : "月"}</th>{["確定実績", "速報", "月次計画", "計画差", "累計"].map((h) => <th key={h} scope="col" className="num">{h}</th>)}<th scope="col">最終更新</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td className="num">{r.fixed === null ? <span className="none">未確定</span> : show(r.fixed)}</td><td className="num">{show(r.flash)}</td><td className="num none">未接続</td><td className="num none">算定不可</td><td className="num">{show(r.ytd)}</td><td>{day(r.updated)}</td></tr>)}</tbody></table></div>
        <div className="table-foot"><span>{unit ? "月次の金額は公表されていないため、四半期で表示しています。" : closed ? "年度が終わった月は、最新の改定値を確定、最初の公表値を速報としています。" : "進行中の年度は、公表済みの値をすべて速報としています。"}累計に入れる値は、1つの期間につき1つだけです。</span><span className="foot-links"><Cite refs={[src]} /><Ask patch={patch} label="関連する質問" /></span></div></>}
    </>
  );
}

const next = (cur: Sort, key: "delta" | "cur"): Sort => (cur === `${key}-asc` ? `${key}-desc` : `${key}-asc`) as Sort;
const aria = (cur: Sort, key: string) => (cur.startsWith(key) ? (cur.endsWith("desc") ? "descending" : "ascending") : undefined) as "ascending" | "descending" | undefined;
const DeltaBar = ({ delta, max }: { delta: number; max: number }) => <span className="delta-bar" data-up={delta >= 0} style={{ width: `${(Math.abs(delta) / max) * 44}%` }} />;

function Delta({ s, v }: { s: Summary; v: View }) {
  const c = s.cockpit, axis = v.basis, [detail, setDetail] = useState(false), [tie, setTie] = useState(false);
  const seg = axis === "seg", basis: Basis = seg ? "location" : axis, view: View = { ...v, basis }, b = BASIS[basis], raw = seg ? segmentLines(s, v) : lines(c, view), units = axis === "market", money2 = axis === "seg" || axis === "location";
  const show = (x: number) => (units ? num(x) : amount(x, v.unit)), diff = (x: number) => (units ? signed(x) : signedAmount(x, v.unit)), unit = units ? "台" : unitName[v.unit];
  const el = elimination(c, v.fy, v.period), con = consolidated(c, v.fy, v.period), w = waterfallFor(s, v), up = money2 ? ["増益", "減益"] : units ? ["増加", "減少"] : ["増収", "減収"];
  const mark = (k: "delta" | "cur") => (v.sort.startsWith(k) ? (v.sort.endsWith("desc") ? " ↓" : " ↑") : "");
  const pick = (k: Axis) => { setTie(false); setDetail(false); setView({ basis: k }); };
  const segSrc: SourceRef = { title: "事業別の営業利益", doc: `${HIST_DOC}（${c.docs.hist}）`, loc: "62〜69行「事業別」", period: `${periodName(v.fy, v.period)}、${periodName(v.fy - 1, v.period)}`, unit: "億円", kind: "実績", formula: `差額 = 当期 − ${prevName(v.period)}`, note: "自動車は、自動車事業と消去の合計" };
  const askFor = (r: Line): Partial<View> => (seg ? { seg: r.name === "自動車" ? "auto" : "fin", ask: "black" } : { region: r.name as Region, ask: r.cur < 0 ? "breakeven" : "breakdown" });
  const why = (r: Line): string => (seg ? (w ? "連結の増減要因を参照" : "手元になし") : !money2 ? "—" : v.fy === 2025 && v.period === "FY" && ["日本", "北米", "欧州"].includes(r.name) ? "販売要因のみ開示" : "未開示");
  return (
    <>
      <div className="row-between"><div className="segmented" role="group" aria-label="区分">{([["seg", "事業別"], ["location", "所在地別"], ["customer", "顧客所在地別（売上高）"], ["market", "仕向地別（台数）"]] as [Axis, string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={k === axis} onClick={() => pick(k)}>{l}</button>)}</div>
        <span className="small">{seg ? `営業利益・${unit}` : b.note(v.unit)}</span></div>
      {!raw ? <Missing what={`この期間の${seg ? "事業別の営業利益" : b.title}`} /> : (() => {
        const rows = sortLines(raw, v.sort), max = Math.max(...rows.map((r) => Math.abs(r.delta)), 1), total = raw.reduce((a, r) => ({ cur: a.cur + r.cur, prev: a.prev + r.prev }), { cur: 0, prev: 0 }), pt = (r: Line) => { const x = contribution(s, v, r); return x === null ? "—" : `${signed(x * 100, 2)}pt`; };
        return (
          <>
            <div className="table-scroll"><table className="region-table" aria-label={`${seg ? "事業別の営業利益" : b.title} ${periodName(v.fy, v.period)}`}>
              <thead><tr><th scope="col">{seg ? "事業" : b.head}</th><th scope="col" className="num">{prevName(v.period)}</th>
                <th scope="col" className="num" aria-sort={aria(v.sort, "cur")}><button type="button" onClick={() => setView({ sort: next(v.sort, "cur") })}>当期{mark("cur")}</button></th>
                <th scope="col" className="num" aria-sort={aria(v.sort, "delta")}><button type="button" onClick={() => setView({ sort: next(v.sort, "delta") })}>差額{mark("delta")}</button></th>
                <th scope="col" className="axis wide"><span>{up[1]}</span><span>0</span><span>{up[0]}</span></th>
                {money2 && <th scope="col" className="num">連結の利益率への寄与</th>}{money2 && <th scope="col">増減要因</th>}<th scope="col"><span className="sr">根拠と質問</span></th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.name} data-on={!seg && r.name === v.region} onClick={seg ? undefined : () => setView({ region: r.name as Region })}>
                  <th scope="row">{seg ? r.name : <button type="button" aria-pressed={r.name === v.region} onClick={(e) => { e.stopPropagation(); setView({ region: r.name as Region }); }}>{r.name}</button>}{r.cur < 0 && <span className="tag bad">赤字</span>}</th>
                  <td className="num">{show(r.prev)}</td><td className="num">{show(r.cur)}</td><td className="num delta" data-up={r.delta >= 0}>{diff(r.delta)}</td>
                  <td className="plot-cell wide" aria-hidden="true"><DeltaBar delta={r.delta} max={max} /></td>
                  {money2 && <td className="num">{pt(r)}</td>}{money2 && <td className="none">{why(r)}</td>}
                  <td className="row-links" onClick={(e) => e.stopPropagation()}><Cite refs={[seg ? segSrc : lineSource(c, view, [r])]} />{money2 && <Ask patch={askFor(r)} />}</td></tr>))}</tbody>
              {money2 && con && <tfoot>{axis === "location" && el && <tr><th scope="row">消去・調整</th><td className="num">{show(el.prev)}</td><td className="num">{show(el.cur)}</td><td className="num">{diff(el.delta)}</td><td className="wide" /><td className="num">{pt(el)}</td><td /><td /></tr>}
                <tr className="sum"><th scope="row">連結</th><td className="num">{show(con.prev)}</td><td className="num">{show(con.cur)}</td><td className="num delta" data-up={con.delta >= 0}>{diff(con.delta)}</td><td className="wide" /><td className="num">{signed((conMargin(s, v) ?? 0) * 100, 2)}pt</td><td /><td /></tr></tfoot>}
              {!money2 && <tfoot><tr className="sum"><th scope="row">合計</th><td className="num">{show(total.prev)}</td><td className="num">{show(total.cur)}</td><td className="num delta" data-up={total.cur >= total.prev}>{diff(total.cur - total.prev)}</td><td className="wide" /><td /></tr></tfoot>}
            </table></div>
            <div className="table-foot"><span>「当期」で並べ替えると赤字の大きい順、「差額」で並べ替えると減益の大きい順になります。</span>
              <span className="foot-links">{axis !== "customer" && !seg && v.fy === 2025 && <button type="button" className="go" aria-expanded={detail} onClick={() => setDetail(!detail)}>{v.region}の四半期推移</button>}
                {w && money2 && <button type="button" className="go" aria-expanded={tie} onClick={() => setTie(!tie)}>連結の増減要因</button>}</span></div>
            {tie && w && <Figure title={`${w.title}・億円`} evidence="会社説明" source={w.source} note={<>要因ごとの足し引きで、因果効果を示すものではありません。<a href={href("bi", { tab: "variance" })}>内訳を見る</a></>}
              table={{ columns: ["要因", "影響額（億円）"], rows: [[w.start.label, num(w.start.value)], ...w.drivers.map((d) => [d.name, signed(d.value)]), [w.end.label, num(w.end.value)]] }}><WaterfallChart start={w.start} steps={w.drivers} endLabel={w.end.label} unit="億円" ariaLabel="連結営業利益の増減要因" /></Figure>}
            {detail && !seg && axis !== "customer" && v.fy === 2025 && <Quarters c={c} v={view} basis={basis} />}
          </>);
      })()}
    </>
  );
}

function Quarters({ c, v, basis }: { c: Data; v: View; basis: Basis }) {
  const market = basis === "market", d = !market && v.unit === "oku" ? 1 : 0, unit = market ? "台" : unitName[v.unit];
  const q = QUARTERS.map((x) => {
    const at = <T extends { name: string; fy: number; period: string }>(rows: T[]) => rows.find((r) => r.name === v.region && r.fy === x.fy && r.period === x.period)!;
    return { ...x, value: market ? at(c.market_sales).units : at(c.regions).op / (v.unit === "oku" ? 100 : 1) };
  });
  return (
    <Figure title={`${v.region}の${BASIS[basis].title.split("の")[1]}・${unit}`} evidence="実績" source={market ? `台数データシート（${c.docs.sheet}）` : `主要財務値推移（${c.docs.hist}）`} table={{ columns: ["四半期", unit], rows: q.map((r) => [r.label, num(r.value, d)]) }}>
      <Bars labels={q.map((r) => r.label)} unit={unit} ticks={q.map((r) => r.tick)} height={200} digits={d} labelAt={market ? [] : q.map((_, i) => i)} ariaLabel={`${v.region}の四半期推移`} series={[{ name: BASIS[basis].title, color: "var(--ink-bar)", values: q.map((r) => r.value) }]} /></Figure>
  );
}

const Tag = ({ kind }: { kind: Evidence }) => <EvidenceTag kind={kind} />;
function Three({ s }: { s: Summary }) {
  const p = s.plan.forecast_fy2026, plan = planFrom(s.waterfall.fy2026plan), l = planLevers(plan), low = (r: number) => operatingProfit(plan, { ...l, volumeMix: r, price: r, purchasing: r, otherCost: r }, 0), none = <span className="none">未開示</span>;
  const op = segOp(s, "all", 2025, "FY")!, a = s.annual.find((r) => r.fiscal_year === 2025)!;
  const rows: [string, ReactNode, ReactNode][] = [
    ["会社の計画・予想", <span className="none">確定済み</span>, <>{num(p.operating_profit)} <Tag kind="会社予想" /></>], ["着地見込", <>{num(op, 1)} <Tag kind="実績" /></>, <>{num(p.operating_profit)} <Tag kind="会社予想" /><small>{day(p.confirmed)}時点で据え置き</small></>],
    ["下振れ（施策の達成率80%）", "—", <>{num(low(0.8))} <Tag kind="試算" /></>], ["下振れ（施策の達成率60%）", "—", <>{num(low(0.6))} <Tag kind="試算" /></>],
    ["施策後", "—", <span className="none">会社予想に含まれる<small>別に足すと二重になる</small></span>], ["目標差", "—", <span className="none">連結の営業利益の目標は未公表</span>],
  ];
  const premise: [string, string, string][] = [["売上高", `${num(a.net_sales!)}億円`, `${num(p.net_sales)}億円`], ["為替", `1ドル${num(a.usdjpy_ytd!, 1)}円、1ユーロ${num(a.eurjpy_ytd!, 1)}円`, `1ドル${p.usdjpy}円、1ユーロ${p.eurjpy}円`], ["設備投資", `${num(a.capex!)}億円`, `${num(p.capex)}億円`], ["世界の小売台数", `${num(a.global_sales! / 10, 1)}万台`, `${num(p.retail_k_units / 10)}万台`], ["金利", "未取得", "未開示"]];
  return (
    <>
      <p>会社が予想を公表しているのは2027年3月期までです。その先の2年は、推測で埋めずに空けています。</p>
      <div className="table-scroll"><table className="wide-table"><caption>連結営業利益、億円</caption><thead><tr><th scope="col">項目</th><th scope="col">2026年3月期（基準年）</th><th scope="col">2027年3月期</th><th scope="col">2028年3月期</th><th scope="col">2029年3月期</th></tr></thead>
        <tbody>{rows.map(([k, x, y]) => <tr key={k}><th scope="row">{k}</th><td>{x}</td><td>{y}</td><td>{none}</td><td>{none}</td></tr>)}
          <tr className="group-row"><th colSpan={5} scope="colgroup">前提</th></tr>{premise.map(([k, x, y]) => <tr key={k}><th scope="row">{k}</th><td>{x}</td><td>{y}</td><td>{none}</td><td>{none}</td></tr>)}</tbody></table></div>
      <div className="table-foot"><span>下振れは、会社が見込む増益額に達成率を掛けた試算です。外部環境は会社の前提のままです。</span><span className="foot-links"><Cite refs={[{ title: "2026年度の会社見通しと前提", doc: p.source, loc: "—", period: "2027年3月期", unit: "億円", kind: "会社予想" }]} /><a className="go" href={here({ sim: "plan" })}>達成率を変えて試算する <span aria-hidden="true">→</span></a></span></div>
    </>
  );
}

function PlanTable({ s, v }: { s: Summary; v: View }) {
  const p = s.plan, last = p.forecast_fy2025.revisions.at(-1)!, f = p.forecast_fy2026, all = v.seg === "all", goal = goalOf(v), c = s.capital, seg = SEG_NAME[v.seg], r = segment(c, seg, 2025)!, q = segment(c, seg, 2024)!, o = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? null : num(x, d));
  type R = { name: string; prev: string | null; fc: string | null; cur: string | null; diff: string | null; next: string | null; mid: string | null; own: string | null; refs: SourceRef[]; ask: AskId; none?: string };
  const fcRef: SourceRef[] = p.forecast_fy2025.revisions.map((x) => ({ title: `会社予想（${day(x.published)}）`, doc: x.source, loc: "通期の業績見通しの表", period: "2026年3月期 通期", unit: "億円", kind: "会社予想", url: x.url }));
  const hist: SourceRef = { title: `${seg}の売上高と営業利益`, doc: `${HIST_DOC}（${s.cockpit.docs.hist}）`, loc: all ? "連結損益計算書" : "62〜69行「事業別」", period: "2026年3月期、2025年3月期", unit: "億円", kind: "実績" }, sales = (fy: number) => segSales(s, v.seg, fy, "FY"), op = (fy: number) => segOp(s, v.seg, fy, "FY"), cap = segmentSources(c);
  const rows: R[] = [
    { name: "売上高", prev: o(sales(2024)), fc: all ? num(last.net_sales) : null, cur: o(sales(2025)), diff: all ? signed(sales(2025)! - last.net_sales, 1) : null, next: all ? num(f.net_sales) : null, mid: null, own: null, refs: [hist, ...(all ? fcRef : [])], ask: "change" },
    { name: "営業利益", prev: o(op(2024)), fc: all ? num(last.operating_profit) : null, cur: o(op(2025)), diff: all ? signed(op(2025)! - last.operating_profit, 1) : null, next: all ? num(f.operating_profit) : null, mid: v.seg === "auto" ? "黒字（関税を除く）" : null, own: null, refs: [hist, ...(all ? fcRef : [])], ask: "black" },
    { name: "NOPAT", prev: o(q.nopat / 100), fc: null, cur: o(r.nopat / 100), diff: null, next: null, mid: null, own: null, refs: cap, ask: "black" }, { name: "平均投下資本", prev: o(q.capital / 100), fc: null, cur: o(r.capital / 100), diff: null, next: null, mid: null, own: null, refs: cap, ask: "roic" },
    { name: "ROIC", prev: rate(q.roic, 2), fc: null, cur: rate(r.roic, 2), diff: null, next: null, mid: null, own: null, refs: cap, ask: "black" }, { name: "WACC", prev: null, fc: null, cur: rate(r.wacc, 2), diff: null, next: null, mid: null, own: null, refs: [waccSource(c)], ask: "wacc50" },
    { name: "差（ROIC − WACC）", prev: null, fc: null, cur: bp(r.spread! * 1e4), diff: null, next: null, mid: null, own: bp(goal), refs: cap, ask: "black" }, { name: "経済利益", prev: null, fc: null, cur: o(r.eva! / 100), diff: null, next: null, mid: null, own: o((goal / 1e4) * (r.capital / 100), 0), refs: cap, ask: "black" },
  ];
  const cell = (x: string | null, k: number) => <td key={k} className={`num${x === null ? " none" : ""}`}>{x ?? "—"}</td>;
  return (
    <>
      <div className="table-scroll"><table className="wide-table"><caption>{seg}、億円（率と差を除く）</caption><thead><tr><th scope="col">項目</th>{["2025年3月期 実績", "2026年3月期 最終予想", "2026年3月期 実績", "実績 − 予想", "2027年3月期 予想", "中計目標", "独自の目標"].map((h) => <th key={h} scope="col" className="num">{h}</th>)}<th scope="col"><span className="sr">根拠と質問</span></th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.name}><th scope="row">{x.name}</th>{[x.prev, x.fc, x.cur, x.diff, x.next, x.mid, x.own].map(cell)}<td className="row-links"><Cite refs={x.refs} /><Ask patch={{ ask: x.ask, fy: 2025, period: "FY" }} /></td></tr>)}</tbody></table></div>
      <p className="small">「—」は、公表されていないか計算していない項目です。{!all && "会社予想は連結だけに公表されています。"}中計目標は「{p.targets.name.replace(/.*「(.*)」/, "$1")}」（{day(p.targets.announced)} 公表）で、「独自の目標」はこの画面で置いた値です。会社の目標ではありません。</p>
    </>
  );
}

function Lower({ s, v }: { s: Summary; v: View }) {
  return (
    <section className="card">
      <div className="subnav" role="tablist" aria-label="詳細">{SUBS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={v.sub === k} onClick={() => setView({ sub: k })}>{l}</button>)}</div>
      {v.sub === "monthly" ? <Monthly s={s} v={v} /> : v.sub === "delta" ? <Delta s={s} v={v} /> : v.sub === "three" ? <Three s={s} /> : <PlanTable s={s} v={v} />}
    </section>
  );
}

export function Cockpit({ s, v }: { s: Summary; v: View }) {
  const demo = v.data === "demo";
  if (v.data === "plan") return <NoPlan />;
  const e = evaluate(DEMO);
  return (
    <div className="sections">
      <div className="page-head"><h1>{demo ? `モデル企業の差は${bp(e.spread)}` : "目標までの距離と、次に確認すること"}</h1><a className="primary" href={here({ sim: "wacc" })}>施策を比べる</a></div>
      <Frames s={s} v={v} />
      <Efficiency s={s} v={v} />
      {demo ? <section className="card"><h2>架空デモで試せること</h2><p>「施策を比べる」で、金利、株主資本コスト、利益の変化が差にどう効くかを確かめられます。同じ120bpでも、財務だけで届く案（B）と、事業の利益改善が要る案（C）では、責任を負う部署が違います。</p><p className="small">優先事項、月次実績、3カ年シナリオには、架空の値を用意していません。</p></section>
        : <><Priorities s={s} v={v} /><Lower s={s} v={v} /></>}
    </div>
  );
}
