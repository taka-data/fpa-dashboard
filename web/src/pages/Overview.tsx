import { useState } from "react";
import { Bars } from "../charts/Bars";
import { DataTable, EvidenceTag, Figure } from "../charts/Figure";
import { periodName } from "../lib/cockpit";
import type { Fin, Summary } from "../lib/data";
import { num, pct, signed } from "../lib/format";
import { SEG_NAME, segOp, segSales } from "../lib/status";
import { href, setView, type View } from "../lib/view";

const IR = "日産「主要財務値推移」（2025年度通期）";
type Metric = "net_sales" | "gross_profit" | "operating_profit";
const NAME: Record<Metric, string> = { net_sales: "売上高", gross_profit: "粗利", operating_profit: "営業利益" };

/** 四半期の推移と、選んだ四半期の前年同期差の内訳 */
function Quarterly({ s, v }: { s: Summary; v: View }) {
  const [metric, setMetric] = useState<Metric>("operating_profit"), [at, setAt] = useState(7), all = v.seg === "all", m = !all && metric === "gross_profit" ? "operating_profit" : metric;
  const q = s.quarterly, val = (r: Fin): number => (all ? r[m]! : m === "net_sales" ? segSales(s, v.seg, r.fiscal_year, r.period!)! : segOp(s, v.seg, r.fiscal_year, r.period as "Q1")!), labels = q.map((r) => `${r.fiscal_year + 1}年3月期 ${r.period}`), values = q.map(val);
  const cur = q[at], prev = q.find((r) => r.fiscal_year === cur.fiscal_year - 1 && r.period === cur.period), part = (k: string, sign: number) => sign * (cur[k]! - prev![k]!);
  const rows: [string, number][] = !prev || !all ? [] : m === "net_sales" ? [["売上高", part("net_sales", 1)]] : [["売上高の増減", part("net_sales", 1)], ["売上原価の増減", part("cogs", -1)], ...(m === "operating_profit" ? [["販管費の増減", part("sga", -1)] as [string, number]] : [])];
  return (
    <section className="card">
      <div className="row-between"><h2>四半期の推移</h2><div className="segmented" role="group" aria-label="指標">{(Object.keys(NAME) as Metric[]).map((k) => <button key={k} type="button" aria-pressed={k === m} disabled={!all && k === "gross_profit"} title={!all && k === "gross_profit" ? "粗利は連結だけが公表されています" : undefined} onClick={() => setMetric(k)}>{NAME[k]}</button>)}</div></div>
      <div className="pair chart-detail">
        <Figure title={`${SEG_NAME[v.seg]}の${NAME[m]}・億円`} evidence="実績" source={IR} note="棒を選ぶと、右に前年同期との差を表示します。" table={{ columns: ["四半期", "億円"], rows: labels.map((l, i) => [l, num(values[i], 1)]) }}>
          <Bars labels={labels} ticks={q.map((r, i): [string, string?] => [r.period!, i % 4 ? undefined : `${r.fiscal_year + 1}/3`])} unit="億円" height={250} labelAt={m === "operating_profit" ? q.map((_, i) => i) : [at]} selected={at} onSelect={setAt} ariaLabel={`${NAME[m]}の四半期推移`} series={[{ name: NAME[m], color: "var(--series-1)", values }]} /></Figure>
        <div aria-live="polite"><h3>{labels[at]}</h3><p className="big-num">{num(values[at], 1)}<small>億円</small></p>
          {!prev ? <p>前年同期は{periodName(cur.fiscal_year - 1)}で、四半期の値を収録していません。</p> : <>
            <p>前年同期は{num(val(prev), 1)}億円、差は{signed(values[at] - val(prev), 1)}億円です。 <EvidenceTag kind="計算" /></p>
            {rows.length > 1 ? <DataTable columns={["差の内訳", "億円"]} rows={[...rows.map(([k, x]) => [k, signed(x, 1)]), ["合計", signed(rows.reduce((a, r) => a + r[1], 0), 1)]]} /> : !all && <p className="small">売上原価と販管費は、事業別の四半期の値が公表されていません。</p>}
            <button type="button" className="go" onClick={() => { setView({ page: "genie", ask: "black", fy: cur.fiscal_year, period: cur.period as "Q1" }); }}>この四半期をGenieに引き継ぐ <span aria-hidden="true">→</span></button></>}</div>
      </div>
    </section>
  );
}

export function Overview({ s, v }: { s: Summary; v: View }) {
  const wf = s.waterfall.fy2025, h1 = s.facts.fy2026_h1;
  const drv = (n: string) => wf.drivers.find((d) => d.name === n)!.value;
  const oneOff = drv("一過性"), op = wf.end.value, underlying = op - oneOff;
  const years = s.annual.map((a) => a.fiscal_year);
  const seg = (y: number, name: string) => s.segments.find((x) => x.axis === "事業" && x.name === name && x.metric === "operating_profit" && x.fiscal_year === y && x.period === "FY")!.value;
  const finance = years.map((y) => seg(y, "販売金融"));
  const auto = years.map((y) => seg(y, "自動車") + seg(y, "消去"));
  const progress = h1.operating_profit / h1.forecast.operating_profit;
  return (
    <>
      <Quarterly s={s} v={v} />
      <section className="card">
        <h2>営業利益{num(op)}億円から一過性の増益要因を除くと、赤字</h2>
        <div className="equation" role="group" aria-label={`営業利益 ${num(op)}億円から一過性の増益要因 ${num(oneOff)}億円を引くと ${num(underlying)}億円`}>
          <div><span className="eq-label">2025年度 営業利益</span><strong>{num(op)}</strong></div>
          <span className="eq-op" aria-hidden="true">−</span>
          <div><span className="eq-label">一過性の増益要因</span><strong>{num(oneOff)}</strong></div>
          <span className="eq-op" aria-hidden="true">=</span>
          <div className="eq-result"><span className="eq-label">一過性を除く営業利益</span><strong>{num(underlying)}</strong><span className="eq-unit">億円</span></div>
        </div>
        <p className="small">一過性は米国・英国の環境規制費用と製品保証引当金の見積り変更で、会社の増減分析に基づく対前年の増減額です。会社は2026年度に、ほぼ同額（{num(s.waterfall.fy2026plan.drivers.find((d) => d.name === "一過性")!.value)}億円）の反動減を見込んでいます。 <EvidenceTag kind="計算" /></p>
      </section>

      <section className="card">
        <h2>自動車事業の赤字を、販売金融が埋めている</h2>
        <Figure title="事業別の営業利益" evidence="実績" source={IR}
          note={`2025年度は自動車事業が${num(auto.at(-1)!)}億円、販売金融が${num(finance.at(-1)!)}億円。この10年で自動車事業が黒字だったのは${years.filter((_, i) => auto[i] > 0).join("、")}年度です。`}
          legend={[{ label: "自動車（消去を含む）", color: "var(--series-1)" }, { label: "販売金融", color: "var(--series-2)" }, { label: "連結の営業利益", color: "var(--ink)", shape: "dot" }]}
          table={{ columns: ["年度", "自動車（億円）", "販売金融（億円）", "連結（億円）"], rows: years.map((y, i) => [`${y}年度`, num(auto[i]), num(finance[i]), num(auto[i] + finance[i])]) }}>
          <Bars labels={years.map((y) => String(y))} total="連結の営業利益" unit="億円" ariaLabel="2016年度から2025年度までの事業別営業利益"
            series={[{ name: "自動車（消去を含む）", color: "var(--series-1)", values: auto }, { name: "販売金融", color: "var(--series-2)", values: finance }]} />
        </Figure>
      </section>

      <section className="card">
        <h2>2026年度の会社予想は、下期に偏っている</h2>
        <p>会社は2026年度の営業利益を{num(h1.forecast.operating_profit)}億円と見込んでいます。上期の実績は{num(h1.operating_profit)}億円で、進捗は{pct(progress)}です（年計に対する進捗率で、達成率ではありません）。残り{num(h1.forecast.operating_profit - h1.operating_profit)}億円を下期に稼ぐ必要があります。前年同期は{num(h1.prior.operating_profit)}億円でした。</p>
        <div className="meter" role="img" aria-label={`通期見通しに対する上期の進捗 ${pct(progress)}`}><span style={{ width: `${progress * 100}%` }} /></div>
        <p className="small">出典: {h1.source}</p>
        <p><a href={href("cockpit", { sim: "plan" })}>施策の達成率を変えて試算する</a></p>
      </section>
    </>
  );
}
