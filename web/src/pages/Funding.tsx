import { Bars } from "../charts/Bars";
import { EvidenceTag, Figure } from "../charts/Figure";
import { Unconnected } from "../components/Actions";
import { useSource } from "../components/Source";
import { amount, money, unitName } from "../lib/cockpit";
import type { Summary } from "../lib/data";
import { day, num } from "../lib/format";
import { href, type View } from "../lib/view";

export function Funding({ s, v }: { s: Summary; v: View }) {
  const f = s.funding, q = f.liquidity, m = f.maturity, open = useSource(), names = Object.keys(m.rows), show = (x: number) => amount(x, v.unit, 0), live = f.bonds.rows.filter((r) => r.closing > 0), paid = f.bonds.rows.filter((r) => r.closing === 0);
  const colors = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--muted-mark)"], o = v.unit === "oku" ? 100 : 1;
  const ref = (title: string, loc: string) => open([{ title, doc: f.source, loc, period: "2026年3月31日時点", unit: "百万円", kind: "実績" }]);
  return (
    <>
      <section className="card">
        <h2>1年以内に{money(m.total[0], v.unit, 0)}が返済期限を迎える。大半は販売金融の借入</h2>
        <dl className="facts">
          <div><dt>自動車事業の手元資金 <EvidenceTag kind="実績" /></dt><dd>{num(q.auto_cash)}億円</dd></div><div><dt>自動車事業のネットキャッシュ <EvidenceTag kind="実績" /></dt><dd>{num(q.auto_net_cash)}億円</dd></div>
          <div><dt>未使用の融資枠 <EvidenceTag kind="会社説明" /></dt><dd>{num(q.committed_unused)}億円</dd></div><div><dt>自動車事業の2026年度の償還 <EvidenceTag kind="会社説明" /></dt><dd>約{num(q.auto_maturity_fy2026)}億円</dd></div></dl>
        <p className="small">自動車事業のネットキャッシュは、前期の{num(q.auto_net_cash_prior)}億円から減りました。{q.note}。</p>
        <Figure title={`年限別の返済予定額・${unitName[v.unit]}`} evidence="実績" source={`${f.source} ${m.source}`} legend={names.map((n, i) => ({ label: n, color: colors[i] }))} table={{ columns: ["年限", ...names, "合計"], rows: m.buckets.map((b, i) => [b, ...names.map((n) => show(m.rows[n][i])), show(m.total[i])]) }}>
          <Bars labels={m.buckets} total="合計" unit={unitName[v.unit]} height={270} ariaLabel="年限別の返済予定額" labelAt={m.buckets.map((_, i) => i)} series={names.map((n, i) => ({ name: n, color: colors[i], values: m.rows[n].map((x) => x / o) }))} /></Figure>
      </section>
      <section className="card">
        <div className="card-head"><h2>社債</h2><button type="button" className="go" onClick={() => ref("社債明細表", "連結附属明細表「社債明細表」")}>出典 <span aria-hidden="true">↗</span></button></div>
        <div className="table-scroll"><table className="wide-table"><caption>2026年3月末に残高のある社債、{unitName[v.unit]}</caption><thead><tr><th scope="col">債務者、銘柄</th><th scope="col">通貨</th><th scope="col" className="num">残高</th><th scope="col" className="num">うち1年以内</th><th scope="col">満期</th><th scope="col" className="num">既存の利率</th><th scope="col">担保</th></tr></thead>
          <tbody>{live.map((r) => <tr key={r.issuer + r.name}><th scope="row">{r.issuer}<small>{r.name}</small></th><td>{r.currency}</td><td className="num">{show(r.closing)}</td><td className="num">{show(r.within_1y)}</td><td>{r.maturity}</td><td className="num">{r.rate_low === r.rate_high ? `${num(r.rate_low, 2)}%` : `${num(r.rate_low, 2)}〜${num(r.rate_high, 2)}%`}</td><td>{r.collateral}</td></tr>)}</tbody>
          <tfoot><tr className="sum"><th scope="row">合計</th><td /><td className="num">{show(f.bonds.total.closing)}</td><td className="num">{show(f.bonds.total.within_1y)}</td><td /><td /><td /></tr></tfoot></table></div>
        <p className="small">この期に{paid.map((r) => r.name).join("、")}を償還しました。</p>
      </section>
      <section className="card">
        <div className="card-head"><h2>借入金とリース債務</h2><button type="button" className="go" onClick={() => ref("借入金等明細表", "連結附属明細表「借入金等明細表」")}>出典 <span aria-hidden="true">↗</span></button></div>
        <div className="table-scroll"><table className="wide-table"><caption>{unitName[v.unit]}</caption><thead><tr><th scope="col">区分</th><th scope="col" className="num">2025年3月末</th><th scope="col" className="num">2026年3月末</th><th scope="col" className="num">平均の利率</th><th scope="col">返済期限</th></tr></thead>
          <tbody>{f.borrowings.rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td className="num">{show(r.opening)}</td><td className="num">{show(r.closing)}</td><td className="num">{num(r.rate, 2)}%</td><td>{r.maturity}</td></tr>)}</tbody>
          <tfoot><tr className="sum"><th scope="row">合計</th><td className="num">{show(f.borrowings.total.opening)}</td><td className="num">{show(f.borrowings.total.closing)}</td><td /><td /></tr></tfoot></table></div>
        <p className="small">{f.borrowings.note}です。ノンリコースの借入は、返済の原資が特定の債権などに限られます。</p>
        <h3>格付け（{day(f.ratings.as_of)}時点）</h3>
        <p>{Object.entries(f.ratings.values).map(([k, x]) => `${k} ${x}`).join("、")} <EvidenceTag kind="実績" /></p>
      </section>
      <Unconnected title="調達条件の見積と契約" tables={[["調達契約", "契約別の残高、保証する会社、固定・変動の別、基準金利、手数料、違約金"], ["調達見積", "金融機関 × 通貨 × 年限、いまの上乗せ金利、見積の有効期限"], ["為替と金利のヘッジ", "契約別のスワップ条件、ヘッジ後の調達率"]]}>
        <p>有価証券報告書には、契約ごとの条件がありません。このため、借り換えでいくら下がるかは確認できません。<a href={href("genie", { ask: "refi" })}>見積を頼む前に確認できること</a></p></Unconnected>
    </>
  );
}
