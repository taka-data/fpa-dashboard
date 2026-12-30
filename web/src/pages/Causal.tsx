import { useState } from "react";
import { DataTable, Figure } from "../charts/Figure";
import { Lines } from "../charts/Lines";
import { Whiskers } from "../charts/Whiskers";
import { type DesignKey, findEffect, type PathRow, type Summary, type WindowKey } from "../lib/data";
import { num, signedPct } from "../lib/format";

const WINDOW: Record<WindowKey, string> = { anticipation: "実施前（25年1〜3月）", tariff25: "25%期（25年4〜9月）", tariff15: "15%期（25年10月〜）" };
const DESIGN: Record<DesignKey, { label: string; treated: string; control: string }> = {
  exports_na: { label: "日本からの北米向け輸出", treated: "北米向け輸出", control: "欧州・中東・その他向け輸出" },
  sales_us: { label: "米国の小売販売", treated: "米国の小売販売", control: "カナダ・メキシコ・欧州・その他の小売販売" },
};
const MONTHLY = "日産「販売・生産・輸出実績」月次（2016年4月〜2026年11月）をもとに作成";

/** 月次は船積みの時期で大きく振れるため、図は四半期の月平均で見せる（推定は月次で行う） */
function quarterly(rows: PathRow[]) {
  const m = new Map<string, PathRow[]>();
  for (const r of rows) {
    const [y, mo] = r.month.split("-").map(Number);
    const k = `${String(y).slice(2)}年${Math.floor((mo - 1) / 3) * 3 + 1}〜${Math.floor((mo - 1) / 3) * 3 + 3}月`;
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m].filter(([, v]) => v.length === 3).map(([label, v]) => ({
    label, actual: v.reduce((a, r) => a + r.actual, 0) / 3, counterfactual: v.reduce((a, r) => a + r.counterfactual, 0) / 3 }));
}

export function Causal({ s }: { s: Summary }) {
  const [design, setDesign] = useState<DesignKey>("exports_na");
  const ex25 = findEffect(s, "exports_na", "tariff25"), exPre = findEffect(s, "exports_na", "anticipation");
  const us25 = findEffect(s, "sales_us", "tariff25"), us15 = findEffect(s, "sales_us", "tariff15");
  const usNaOnly = findEffect(s, "sales_us", "tariff25", "カナダ・メキシコのみ");
  const noEu = (w: WindowKey) => findEffect(s, "exports_na", w, "欧州を除く");
  const d = DESIGN[design];
  const q = quarterly(s.causal_path.filter((r) => r.design === design));
  const at = (l: string) => q.findIndex((r) => r.label === l);
  const specs = [...new Set(s.causal_summary.filter((e) => e.design === design).map((e) => e.spec))];
  const rows = (Object.keys(WINDOW) as WindowKey[]).flatMap((w) => specs.map((spec) => {
    const e = findEffect(s, design, w, spec);
    return { group: WINDOW[w], label: spec, value: e.effect, low: e.ci_low, high: e.ci_high, p: e.p_value, main: spec === "主分析" };
  }));
  return (
    <>
      <section className="card">
        <h2>関税で米国の販売台数が減ったとは確認できない</h2>
        <p>2025年4月、米国は輸入車に25%の追加関税をかけ、9月に日本製の乗用車を合計15%に引き下げました。関税が無かった場合の台数を推定し、実績と比べました。</p>
        <ul className="findings">
          <li><strong>米国の小売販売: 25%期に{signedPct(us25.effect)}。</strong>90%区間は{signedPct(us25.ci_low)}〜{signedPct(us25.ci_high)}で、減少は検出できません。「影響ゼロ」の証明ではなく、1割強までの減少は見逃している可能性があります。カナダ・メキシコだけと比べると{signedPct(usNaOnly.effect)}（p={usNaOnly.p_value.toFixed(2)}）で、これも偶然の範囲を出ません。</li>
          <li><strong>日本からの北米向け輸出: 25%期に{signedPct(ex25.effect)}。</strong>90%区間は{signedPct(ex25.ci_low)}〜{signedPct(ex25.ci_high)}（p={ex25.p_value.toFixed(2)}）です。しかも実施前の1〜3月に、すでに{signedPct(exPre.effect)}でした。関税だけの効果とは言えません。</li>
        </ul>
        <p>会社が開示した関税の影響は、2025年度に営業利益で{num(s.waterfall.fy2025.drivers.find((x) => x.name === "関税")!.value)}億円です。台数の減少が見えないことと合わせると、負担は主に台数ではなく採算に表れたと解釈できます。</p>
      </section>
      <section className="card">
        <div className="segmented" role="group" aria-label="分析対象">{(Object.keys(DESIGN) as DesignKey[]).map((k) => <button key={k} type="button" aria-pressed={k === design} onClick={() => setDesign(k)}>{DESIGN[k].label}</button>)}</div>
        <Figure title={`${d.label}: 実績と、関税が無かった場合の推定`} evidence="モデル推定" source={MONTHLY}
          note="四半期ごとの月平均台数。関税が無かった場合の推定は、比較対象の動きと例年の季節性から求めています。"
          legend={[{ label: "実績", color: "var(--series-1)", shape: "line" }, { label: "関税が無かった場合の推定", color: "var(--series-2)", shape: "dash" }]}
          table={{ columns: ["四半期", "実績（台/月）", "推定（台/月）", "差"], rows: q.map((r) => [r.label, num(r.actual), num(r.counterfactual), signedPct(r.actual / r.counterfactual - 1)]) }}>
          <Lines labels={q.map((r) => r.label)} unit="台" ariaLabel={`${d.label}の実績と推定の推移`}
            markers={[{ at: at("25年4〜6月"), label: "25%適用" }, { at: at("25年10〜12月"), label: "15%に引下げ" }]}
            lines={[{ name: "実績", color: "var(--series-1)", values: q.map((r) => r.actual) }, { name: "推定", color: "var(--series-2)", values: q.map((r) => r.counterfactual), dashed: true }]} />
        </Figure>
        <Figure title={`${d.label}への効果の推定値`} evidence="モデル推定" source={MONTHLY}
          note="点が推定値、線が90%区間。線がゼロをまたぐ場合、効果があったとは言えません。灰色は比較対象を変えた場合の結果です。"
          table={{ columns: ["期間・比較対象", "推定値", "90%区間", "p値", "p値（コロナ期を除く）"], rows: s.causal_summary.filter((e) => e.design === design).map((e) => [`${WINDOW[e.window]}・${e.spec}`, signedPct(e.effect), `${signedPct(e.ci_low)}〜${signedPct(e.ci_high)}`, e.p_value.toFixed(2), e.p_value_ex_covid?.toFixed(2) ?? "–"]) }}>
          <Whiskers rows={rows} ariaLabel={`${d.label}への期間別の推定効果`} />
        </Figure>
        {design === "exports_na"
          ? <p>欧州を比較対象から除くと、減少は25%期に{signedPct(noEu("tariff25").effect)}（p={noEu("tariff25").p_value.toFixed(2)}）、15%期に{signedPct(noEu("tariff15").effect)}（p={noEu("tariff15").p_value.toFixed(2)}）となり、どちらも統計的に有意です。比較対象の選び方で結論が変わるということです。有意になる条件を選ぶと誤った結論になりやすいため、北米以外の地域をすべて使った結果を主分析にしています。</p>
          : <p>15%期の{signedPct(us15.effect)}は、関税で販売が増えたという意味ではありません。比較対象の欧州などが同じ時期に落ち込んでおり、カナダ・メキシコだけと比べると差は消えます。</p>}
      </section>
      <section className="card">
        <h2>推定の方法</h2>
        <ol className="steps">
          <li><strong>季節性を除く。</strong>各月の台数（対数）を、2023〜2024年の同じ月の平均と比べます。</li>
          <li><strong>比較対象との差をとる。</strong>{d.treated}の変化から、{d.control}の変化を引きます（差の差分析）。</li>
          <li><strong>偶然でも起きる差かを調べる。</strong>関税が無かった過去の月を実施月とみなして同じ計算を{findEffect(s, design, "tariff25").n_placebo}回繰り返し、その分布と比べます（プラセボ検定）。</li>
        </ol>
        <h3>この推定の弱いところ</h3>
        <DataTable text columns={["前提", "状況"]} rows={[
          ["実施前は同じように動いていた", "輸出では成り立っていません。実施前の1〜3月に差が出ています"],
          ["比較対象は関税の影響を受けない", "比較対象に含まれるサウジアラビア向けが32%増えており、米国向けを振り替えた可能性があります。その場合、輸出の減少を過大に見積もります"],
          ["分析対象が関税の対象だけを含む", "北米向けの輸出には、18%増えたカナダ向けが含まれます。その分、米国向けだけの減少は見えにくくなります"],
          ["同じ時期にほかの大きな変化が無い", "新型車の投入や在庫調整、工場再編が重なっています"],
          ["地域区分が一貫している", "中東とその他は2023年4月に組み替えられたため、合算して使っています"],
        ]} />
        <p>Re:Nissanのコスト削減についても、同業との比較による推定（合成コントロール）を試しました。比較できる国内メーカーが日産を含め6社しかなく、どんな結果でもp値が約0.17までしか下がらないため、因果推定としては採用していません。</p>
        <p className="small">関税の適用日: {s.facts.tariff_dates.map((t, i) => <span key={t.date}>{i > 0 && "、"}<a href={t.source}>{t.date} {t.label}</a></span>)}</p>
      </section>
    </>
  );
}
