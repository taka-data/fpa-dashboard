import { useMemo, useState } from "react";
import { WaterfallChart } from "../charts/Bars";
import { EvidenceTag, Figure } from "../charts/Figure";
import { findEffect, type Summary } from "../lib/data";
import { num, pct, signed, signedPct } from "../lib/format";
import { breakEvenRate, contributions, type Levers, operatingProfit, planFrom, planLevers, usRiskOku } from "../lib/scenario";

type NumKey = Exclude<keyof Levers, "usVolumeRisk">;
const IMPROVE: [NumKey & keyof ReturnType<typeof planFrom>["improvements"], string][] = [["volumeMix", "台数・車種構成"], ["price", "価格・販売費用"], ["purchasing", "購買コスト"], ["otherCost", "その他のコスト"]];
const EXTERNAL: [NumKey & keyof ReturnType<typeof planFrom>["externals"], string, number, number][] = [["fx", "為替", -1500, 1000], ["tariff", "関税", -1000, 2000], ["materials", "原材料", -2000, 0], ["inflation", "インフレーション", -1500, 0]];

export function Plan({ s }: { s: Summary }) {
  const plan = useMemo(() => planFrom(s.waterfall.fy2026plan), [s]);
  const [l, setL] = useState<Levers>(() => planLevers(plan));
  const mp = s.marginal_profit.fy, ci = findEffect(s, "sales_us", "tariff25");
  const risk = usRiskOku(s.facts.us_consolidated_sales_fy2025.value, ci.ci_low, mp.yen10k_per_unit);
  const op = operatingProfit(plan, l, risk), be = breakEvenRate(plan, l, risk);
  const sales = s.facts.fy2026_h1.forecast.net_sales;
  const set = (k: NumKey, v: number) => setL({ ...l, [k]: v });
  const all = (r: number) => setL({ ...planLevers(plan), volumeMix: r, price: r, purchasing: r, otherCost: r });
  const c = contributions(plan, l, risk);
  const fy = s.annual.at(-1)!, autoOp = s.segments.filter((x) => x.axis === "事業" && x.metric === "operating_profit" && x.fiscal_year === 2025 && x.period === "FY" && x.name !== "販売金融").reduce((a, x) => a + x.value, 0);
  const needK = -autoOp * 1e8 / (mp.yen10k_per_unit * 1e4) / 1e3;
  return (
    <>
      <h3>2026年度の会社予想は、どこまで未達に耐えられるか <EvidenceTag kind="試算" /></h3>
      <p>会社予想を出発点に、施策の達成率と外部環境を動かして営業利益を計算します。会社予想どおりなら{num(plan.planned)}億円です。</p>
      <section className="sim">
        <div className="controls">
          <div className="presets"><span>施策の達成率</span>{[1, 0.8, 0.6].map((r) => <button key={r} type="button" onClick={() => all(r)}>{r === 1 ? "会社予想どおり" : `一律${r * 100}%`}</button>)}</div>
          <fieldset><legend>改善施策（会社予想に対する達成率）</legend>
            {IMPROVE.map(([k, name]) => (
              <label key={k} className="slider"><span>{name}<small>会社予想 {signed(plan.improvements[k])}億円</small></span>
                <input type="range" min={0} max={1.2} step={0.05} value={l[k]} onChange={(e) => set(k, Number(e.target.value))} aria-valuetext={pct(l[k])} /><output>{pct(l[k])}</output></label>))}
          </fieldset>
          <fieldset><legend>外部環境（前年からの影響額、億円）</legend>
            {EXTERNAL.map(([k, name, lo, hi]) => (
              <label key={k} className="slider"><span>{name}<small>会社予想 {signed(plan.externals[k])}</small></span>
                <input type="range" min={lo} max={hi} step={50} value={l[k]} onChange={(e) => set(k, Number(e.target.value))} aria-valuetext={`${signed(l[k])}億円`} /><output>{signed(l[k])}</output></label>))}
            <label className="check"><input type="checkbox" checked={l.usVolumeRisk} onChange={(e) => setL({ ...l, usVolumeRisk: e.target.checked })} />
              <span>関税で米国販売が{signedPct(ci.ci_low)}になった場合を加える（{num(risk)}億円）<small>推定の90%区間の下限。減少を見逃していた場合の目安</small></span></label>
          </fieldset>
        </div>
        <div className="outcome" aria-live="polite">
          <span className="eq-label">2026年度の営業利益 <EvidenceTag kind="試算" /></span>
          <strong className="hero">{num(op)}<small>億円</small></strong>
          <p>営業利益率 {pct(op / sales, 1)}、会社予想との差 {signed(op - plan.planned)}億円</p>
          <p className="callout">{be > 1.2 ? "この外部環境では、施策を120%達成しても営業赤字です。" : be <= 0 ? "この外部環境では、施策の効果が無くても営業黒字です。" : <>施策の達成率が<strong>{pct(be)}</strong>を下回ると営業赤字になります。</>}</p>
          <p className="small">上期の実績は{num(s.facts.fy2026_h1.operating_profit)}億円です。</p>
        </div>
      </section>
      <section>
        <Figure title="2025年度からの増減" evidence="試算" source={`${s.waterfall.fy2026plan.source} の要因別の見通しに、上の達成率と影響額を反映`}
          legend={[{ label: "増益", color: "var(--pos)" }, { label: "減益", color: "var(--neg)" }, { label: "営業利益", color: "var(--ink-bar)" }]}
          table={{ columns: ["要因", "影響額（億円）"], rows: [["2025年度", num(plan.base)], ...c.map((x) => [x.name, signed(x.value)]), ["2026年度（試算）", num(op)]] }}>
          <WaterfallChart start={{ label: "2025年度", value: plan.base }} steps={c} endLabel="試算" unit="億円" ariaLabel="試算した営業利益の増減" />
        </Figure>
      </section>
      <section>
        <h3>自動車事業の黒字化に必要な台数</h3>
        <p>2025年度は連結売上台数が{num(-mp.delta_k_units, 1)}千台減り、台数の影響で{num(-mp.effect_oku)}億円の減益でした。割り返すと、1台あたりの限界利益は約{num(mp.yen10k_per_unit)}万円です。第4四半期だけで計算しても約{num(s.marginal_profit.q4.yen10k_per_unit)}万円で、大きくは変わりません。</p>
        <p>この単価で自動車事業の赤字{num(-autoOp)}億円を台数だけで埋めるには、約{num(needK / 10)}万台の上積みが必要です。2025年度の{num(fy.consolidated_sales! / 10)}万台に対して{pct(needK / fy.consolidated_sales!)}の増加にあたり、台数だけでの黒字化は現実的ではありません。 <EvidenceTag kind="試算" /></p>
      </section>
      <section>
        <h3>試算の前提</h3>
        <ul>
          <li>要因別の内訳は、2025年度の決算時に公表されたものです。営業利益の予想{num(plan.planned)}億円は、2026年11月の第2四半期決算でも変わっていません。</li>
          <li>達成率は、会社が見込む増益額に比例して効くと仮定しています。施策どうしの相互作用は考えていません。</li>
          <li>一過性の剥落（{num(plan.oneOff)}億円）とその他（{num(plan.other)}億円）は、会社予想のまま固定しています。</li>
          <li>為替は円レートではなく影響額で動かします。1円あたりの感応度は、手元の開示資料から確かな値を得られなかったためです。</li>
          <li>1台あたりの限界利益には、国別の販売構成の変化も含まれます。</li>
        </ul>
      </section>
    </>
  );
}
