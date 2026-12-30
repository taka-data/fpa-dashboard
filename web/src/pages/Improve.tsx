import { WaterfallChart } from "../charts/Bars";
import { EvidenceTag, Figure } from "../charts/Figure";
import { useSource } from "../components/Source";
import { hasCapital, points, rate, regionRoic, roicAfterCut } from "../lib/capital";
import { costCut, HIST_DOC, periodName, regionRow } from "../lib/cockpit";
import type { Summary } from "../lib/data";
import { num, rateText, signed } from "../lib/format";
import { Missing } from "../components/Actions";
import { DEFAULT, href, REGIONS, setView, type View } from "../lib/view";

const o = (v: number) => num(v / 100, 2), so = (v: number) => signed(v / 100, 2);

export function Improve({ s, v, onAdd }: { s: Summary; v: View; onAdd: () => void }) {
  const open = useSource(), r = regionRow(s.cockpit, v.region, v.fy, v.period);
  const head = <div className="row-between"><h3>費用を減らすと、営業利益はどう変わるか <EvidenceTag kind="試算" /></h3>{r && <button type="button" className="primary" onClick={onAdd}>議案に追加</button>}</div>;
  if (!r) return <>{head}<Missing what="この期間の所在地別の損益" /></>;
  const c = costCut(r, v.rate), max = Math.max(5, Math.ceil(v.rate)), m = (op: number) => `${num((op / r.sales) * 100, 2)}%`;
  const rows: [string, string, string, string][] = [
    ["売上高", o(r.sales), o(r.sales), "0.00"], ["営業費用", o(c.cost), o(c.cost - c.saved), so(-c.saved)], ["営業利益", o(r.op), o(c.after), so(c.saved)],
    ["営業利益率", m(r.op), m(c.after), `${signed((c.saved / r.sales) * 100, 2)}pt`],
  ];
  const cap = hasCapital(s.capital, v) ? regionRoic(s.capital, v.region) : null;
  if (cap) { const after = roicAfterCut(cap, r, v.rate); rows.push(["自動車のROIC", rate(cap.roic), rate(after), points(after - cap.roic)]); }
  return (
    <>
      {head}
      <div className="segmented" role="group" aria-label="地域">{REGIONS.map((n) => <button key={n} type="button" aria-pressed={n === v.region} onClick={() => setView({ region: n })}>{n}</button>)}</div>
      <section className="improve">
        <div>
          <h4>{v.region}の営業費用を{rateText(v.rate)}削減</h4>
          <p className="answer" aria-live="polite">{c.after < -0.5 ? <>{o(c.saved)}億円改善し、<strong>{o(-c.after)}億円の赤字</strong>が残ります。</> : Math.abs(c.after) <= 0.5 ? <><strong>損益がゼロ</strong>になります。</> : <>{o(c.saved)}億円改善し、営業利益は<strong>{o(c.after)}億円</strong>になります。</>}</p>
          <label className="rate"><span>削減率</span><input type="range" min={0} max={max} step={0.05} value={v.rate} onChange={(e) => setView({ rate: Number(e.target.value) })} aria-valuetext={`${num(v.rate, 2)}%`} /><output>{num(v.rate, 2)}%</output></label>
          <div className="actions">{r.op < 0 && <button type="button" className="outline" onClick={() => setView({ rate: Number(c.breakEven.toFixed(6)) })}>損益ゼロに合わせる</button>}<button type="button" className="outline" onClick={() => setView({ rate: DEFAULT.rate })}>初期値に戻す</button></div>
          {r.op < 0 && <p>損益ゼロに必要な削減率は約{num(c.breakEven, 2)}%です。</p>}
          <p className="muted">売上高は変わらないと仮定しています。どの費用を減らせるかは、費目別の内訳が未開示のため分かりません。</p>
        </div>
        <div>
          <table className="compare"><caption>{periodName(v.fy, v.period)}・億円</caption><thead><tr><th scope="col">項目</th><th scope="col" className="num">現状</th><th scope="col" className="num">施策後</th><th scope="col" className="num">差</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x[0]} className={x[0] === "営業利益" ? "sum" : ""}><th scope="row">{x[0]}</th><td className="num">{x[1]}</td><td className="num">{x[2]}</td><td className="num">{x[3]}</td></tr>)}</tbody></table>
          <p className="muted">{cap ? <>{v.region}の自動車のWACCは{rate(cap.wacc)}です。ROICは販売金融の利益を除き、削減額がすべて自動車の利益になると仮定しています。</> : <>ROICとWACCは、2026年3月期の通期だけを計算しています。</>}<a href={href("bi", { tab: "capital" })}>計算の前提を見る</a></p>
          <button type="button" className="go" onClick={() => open([{ title: `${v.region}の売上高と営業利益`, doc: `${HIST_DOC}（${s.cockpit.docs.hist}）`, loc: r.cells, period: periodName(v.fy, v.period), unit: "百万円", kind: "試算", formula: "営業費用 = 売上高 − 営業利益\n削減額 = 営業費用 × 削減率\n施策後の営業利益 = 営業利益 + 削減額", note: "売上高は地域間の内部取引を含む" }])}>根拠と計算式 <span aria-hidden="true">↗</span></button>
        </div>
      </section>
      <Figure title={`${v.region}の営業利益・億円`} evidence="試算" source={`${HIST_DOC} ${r.cells} をもとに計算`} table={{ columns: ["項目", "億円"], rows: [["現状", o(r.op)], ["費用削減", so(c.saved)], ["施策後", o(c.after)]] }}>
        <WaterfallChart start={{ label: "現状", value: r.op / 100 }} steps={[{ name: "費用削減", value: c.saved / 100 }]} endLabel="施策後" unit="億円" digits={1} height={230} ariaLabel="費用削減による営業利益の変化" /></Figure>
      <section>
        <h3>いまは試算できない案</h3>
        <p>借り換えは、契約別の金利、返済時期、借り換える金額が分からないため計算していません。米国への生産移管は、工場の余力、設備投資、運転資本、移行費用、残存価値が分からないため計算していません。</p>
      </section>
    </>
  );
}
