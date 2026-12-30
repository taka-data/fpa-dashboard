import { EvidenceTag } from "../charts/Figure";
import { Compare } from "../components/Compare";
import { useSource } from "../components/Source";
import { type Capital as Data, companyRows, companySources, countrySources, type CountryWacc, financeRows, financeSources, oku, points, rate, regionRoic, regionRows, regionSources, requiredOp, segment, segmentRows, segmentSources } from "../lib/capital";
import type { Summary } from "../lib/data";
import { num, signed } from "../lib/format";
import { periodName } from "../lib/cockpit";
import { SEG_NAME, segSales } from "../lib/status";
import { href, REGIONS, type Seg, type View } from "../lib/view";

const abs = (mil: number) => oku(Math.abs(mil));

function Segments({ c }: { c: Data }) {
  const a = segment(c, "自動車")!, f = segment(c, "販売金融")!, t = segment(c, "連結")!, p = segment(c, "自動車", c.fy - 1)!, w = c.finance_wacc;
  const row = (label: string, k: (r: typeof a) => string, sum = false) => <tr className={sum ? "sum" : ""}><th scope="row">{label}</th>{[a, f, t].map((r) => <td key={r.name} className="num">{k(r)}</td>)}</tr>;
  return (
    <section className="card">
      <h2>事業別: 赤字の自動車が、連結の利回りを押し下げている</h2>
      <p>自動車のROICは、前期の{rate(p.roic)}から{rate(a.roic)}に下がりました。販売金融はWACCをわずかに上回りますが、差は{num(f.spread! * 100, 1)}ポイントしかありません。βの前提を{num(w.beta_u, 2)}から{num(w.breakeven_beta_u, 2)}に上げると、差はなくなります。</p>
      <Compare title="事業別のROICとWACC" kind="試算" rows={segmentRows(c)} sources={segmentSources(c)} head="事業" note="ROICは開示値からの計算、WACCは前提を置いた試算です。" />
      <div className="table-scroll" tabIndex={0} role="region" aria-label="事業別の計算過程"><table className="compare"><caption>計算の過程（2026年3月期）</caption>
        <thead><tr><th scope="col">項目</th><th scope="col" className="num">自動車</th><th scope="col" className="num">販売金融</th><th scope="col" className="num">連結</th></tr></thead>
        <tbody>{row("営業利益", (r) => oku(r.op))}{row("足し戻す支払利息", (r) => oku(r.interest))}{row("税引後の利益", (r) => oku(r.nopat), true)}{row("投下資本（2025年3月末）", (r) => oku(r.opening))}{row("投下資本（2026年3月末）", (r) => oku(r.closing))}{row("平均投下資本", (r) => oku(r.capital), true)}{row("WACCに届く税引後の利益", (r) => oku(r.required!))}</tbody></table></div>
      <p className="small">自動車のROICは、分母を有形固定資産と運転資本だけにすると{rate(a.roic_operating)}、内部取引の利息の消去を利益に含めないと{rate(a.roic_ex_elimination)}です。どの定義でもマイナスです。</p>
    </section>
  );
}

function Regions({ c }: { c: Data }) {
  const t = c.region_tie, na = regionRoic(c, "北米"), jp = regionRoic(c, "日本");
  return (
    <section className="card">
      <h2>地域別: 自動車だけで見ると、北米は{abs(na.auto_op)}の赤字</h2>
      <p className="notice">地域別の投下資本は開示されていません。この表は、有形固定資産に、売上高の比で配分した運転資本を足した試算です。会社の数値ではありません。</p>
      <p>会社が開示する所在地別の営業利益には、販売金融の利益が混ざっています。北米の黒字{oku(na.op)}から、米国・カナダ・メキシコの販売金融会社の利益{oku(na.finance_op)}を引くと、自動車は赤字です。日本も、開示では{oku(jp.op)}の黒字ですが、自動車だけでは{abs(jp.auto_op)}の赤字になります。</p>
      <Compare title="自動車事業の地域別ROICとWACC" kind="試算" rows={regionRows(c)} sources={regionSources(c)} head="地域" note="分母は有形固定資産と運転資本です。現金などを含む事業別のROICとは比べられません。" />
      <div className="table-scroll" tabIndex={0} role="region" aria-label="地域別の計算過程"><table className="compare"><caption>計算の過程（2026年3月期・億円）</caption>
        <thead><tr><th scope="col">地域</th><th scope="col" className="num">営業利益（開示）</th><th scope="col" className="num">販売金融会社</th><th scope="col" className="num">自動車</th><th scope="col" className="num">自動車（前期）</th><th scope="col" className="num">有形固定資産</th><th scope="col" className="num">運転資本</th></tr></thead>
        <tbody>{c.regions.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td className="num">{num(r.op / 100)}</td><td className="num">{r.finance_known ? num(r.finance_op / 100) : "未開示"}</td><td className="num"><strong>{num(r.auto_op / 100)}</strong></td><td className="num">{num(r.auto_op_prev / 100)}</td><td className="num">{num(r.ppe / 100)}</td><td className="num">{num(r.working / 100)}</td></tr>)}</tbody></table></div>
      <ul className="small">
        <li>欧州のROICが極端に低いのは、減損で有形固定資産が{oku(regionRoic(c, "欧州").ppe)}まで減り、分母が小さいためです。利回りより赤字の金額を見てください。</li>
        <li>アジアの利益は上限です。国別に開示の無い販売金融の利益が{oku(t.finance_rest)}あり、どの地域の分か分からないため引いていません。</li>
        <li>5地域の合計{oku(t.auto_total)}に消去{signed(t.elimination / 100)}億円を足し、未配分の販売金融{oku(t.finance_rest)}を引くと、開示された自動車の{oku(t.auto_segment)}に一致します。</li>
      </ul>
    </section>
  );
}

function Countries({ c }: { c: Data }) {
  const open = useSource(), max = Math.max(...c.countries.map((r) => r.wacc_usd)), i = c.inputs;
  const line = (r: CountryWacc) => (
    <tr key={r.country}><th scope="row">{r.country}</th><td className="num">{num(r.units)}</td><td>{r.rating}</td>
      <td className="num wacc-cell"><span className="wacc-bar" aria-hidden="true"><i style={{ width: `${(r.wacc_usd / max) * 100}%` }} /></span><b>{rate(r.wacc_usd)}</b></td>
      <td className="num">{r.wacc_local === null ? "—" : rate(r.wacc_local)}</td>
      <td className="num">{r.plant === null ? "—" : num(r.plant / 100)}</td><td className="num">{r.required === null ? "—" : num(r.required / 100)}</td><td className="num">{r.negative_equity === null ? "—" : num(r.negative_equity / 100)}</td></tr>);
  return (
    <section className="card">
      <h2>国別: 販売金融は5か国、WACCは30か国まで計算できる</h2>
      <Compare title="販売金融の国別ROICとWACC" kind="試算" rows={financeRows(c)} sources={financeSources(c)} head="国" note="現地通貨建ての利回りです。国債利回りが違うため、国どうしではROICではなくWACCとの差を比べます。" />
      <p>5か国ともWACCを上回りますが、差は{points(Math.min(...c.finance.map((r) => r.spread)))}から{points(Math.max(...c.finance.map((r) => r.spread)))}と小さく、前提が少し変われば逆転します。</p>
      <h3>自動車の国別WACC <EvidenceTag kind="試算" /></h3>
      <p>国別の自動車の利益は<strong>未開示</strong>です。地域と国が同じ日本を除き、ROICは地域までしか計算できません。代わりに、開示されている5つの海外子会社について、設備の簿価にWACCを掛け、年に必要な税引後の利益を求めました。</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="国別のWACC"><table className="country-table">
        <thead><tr><th scope="col">国</th><th scope="col" className="num">小売台数</th><th scope="col">格付け</th><th scope="col" className="num">WACC（米ドル建て）</th><th scope="col" className="num">WACC（現地通貨建て）</th><th scope="col" className="num">設備の簿価（億円）</th><th scope="col" className="num">必要な利益（億円）</th><th scope="col" className="num">債務超過（億円）</th></tr></thead>
        {REGIONS.map((g) => <tbody key={g}><tr className="group-row"><th colSpan={8} scope="colgroup">{g}　<span>自動車のROIC {rate(regionRoic(c, g).roic)}</span></th></tr>{c.countries.filter((r) => r.region === g).sort((a, b) => b.units - a.units).map(line)}</tbody>)}
      </table></div>
      <button type="button" className="go" onClick={() => open(countrySources(c))}>計算式と出典 <span aria-hidden="true">↗</span></button>
      <p>計算の確かめとして、日産が前期の減損テストで使った北米の割引率{num(i.company_rate.value, 2)}%と比べました。ここで計算した米国のWACCは{rate(i.us_wacc, 2)}で、近い値です。</p>
      <p className="small">現地通貨建ては、公的な10年国債利回りを確認できた12か国だけです。中国の台数は大半が持分法の合弁会社のもので、連結の利益には営業利益として入りません。債務超過は、有価証券報告書に開示のある主要子会社の額です。</p>
    </section>
  );
}

function Companies({ c }: { c: Data }) {
  const na = c.companies.find((r) => r.roa !== undefined)!, body = c.companies.find((r) => r.name.startsWith("日産車体"))!;
  return (
    <section className="card">
      <h2>会社別: 日産車体も資本コストに届いていない</h2>
      <Compare title="会社別のROICとWACC" kind="試算" rows={companyRows(c)} sources={companySources(c)} head="会社" note="営業利益と有利子負債が開示されている3社だけを計算しています。" />
      <p>日産車体は黒字ですが、自動車事業のWACCを当てはめると{num(Math.abs(body.spread!) * 100, 1)}ポイント届きません。日産自動車の単体は、投下資本の約半分が関係会社株式で、その配当は営業利益に入らないため、ROICが低く出ます。</p>
      <p className="small">北米日産会社は、営業利益と有利子負債が未開示です。開示値から分かるのは、総資産経常利益率{rate(na.roa)}と自己資本利益率{rate(na.roe)}までです。</p>
    </section>
  );
}

function Wacc({ c }: { c: Data }) {
  const h = c.share, i = c.inputs, b = c.auto_cases[0];
  return (
    <section className="card">
      <h2>WACCの前提: 株価は有価証券報告書から逆算した</h2>
      <p>2026年3月末の株価は{num(h.price, 1)}円、時価総額は{oku(h.market_cap)}です。有価証券報告書の株主総利回り{num(h.tsr * 100, 1)}%を、株価について解きました。</p>
      <p className="formula">株価 = 株主総利回り {num(h.tsr * 100, 1)}% × 5年前の株価 {num(h.base, 1)}円 − 5年間の配当 {num(h.dividends)}円 = {num(h.price, 1)}円</p>
      <p className="small">5年前の株価は、PERと1株当たり利益が分かる4年分から逆算し、互いに1円以内で合うことを確かめました。株価サイトが載せている2026年3月31日の株価は333円です。 <EvidenceTag kind="計算" /></p>
      <p>時価総額は自己資本の{num(h.pbr, 2)}倍です。販売金融の自己資本{oku(h.finance_equity)}だけで時価総額を上回るため、株式市場は自動車事業にマイナスの価値を付けている計算になります。</p>
      <h3>自動車事業のWACCと、前提を変えたときの値 <EvidenceTag kind="試算" /></h3>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="WACCの感応度"><table>
        <thead><tr><th scope="col">前提</th><th scope="col" className="num">金利</th><th scope="col" className="num">β</th><th scope="col" className="num">株主資本コスト</th><th scope="col" className="num">負債コスト</th><th scope="col" className="num">株主資本の割合</th><th scope="col" className="num">WACC</th></tr></thead>
        <tbody>{c.auto_cases.map((r) => <tr key={r.name} className={r === b ? "sum" : ""}><th scope="row">{r.name}</th><td className="num">{rate(r.rf)}</td><td className="num">{num(r.beta, 2)}</td><td className="num">{rate(r.ke)}</td><td className="num">{rate(r.kd)}</td><td className="num">{rate(r.equity)}</td><td className="num">{rate(r.wacc)}</td></tr>)}</tbody></table></div>
      <p>前提を変えても、WACCは{rate(Math.min(...c.auto_cases.map((r) => r.wacc)))}から{rate(Math.max(...c.auto_cases.map((r) => r.wacc)))}の範囲です。ROICがマイナスなので、自動車がWACCを下回るという結論は変わりません。</p>
      <h3>使った値</h3>
      <dl className="known">
        <div><dt>金利</dt><dd>日本の10年国債{num(i.bonds.日本[0], 3)}%、米国の10年国債{num(i.bonds.米国[0], 2)}%から、国の信用リスク分を差し引いた値</dd></div>
        <div><dt>β</dt><dd><a href={i.beta.url}>{i.beta.source}</a>の負債なしβ。自動車{num(i.beta.auto.unlevered, 2)}、販売金融{num(i.beta.finance.unlevered, 2)}。日産自身の株価からは推定していません</dd></div>
        <div><dt>リスク</dt><dd><a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/ctryprem.html">{c.sources.country_risk}</a>。事業別は売上高、地域別は小売台数で国を加重</dd></div>
        <div><dt>負債コスト</dt><dd>国債利回りに、日産の社債の上乗せ{num(i.credit.spread, 2)}%を足した値。<a href={i.credit.url}>{i.credit.source}</a></dd></div>
        <div><dt>資本構成</dt><dd>自動車の第三者借入{oku(i.auto_debt)}と時価総額{oku(h.market_cap)}。負債は株主資本の{num(i.auto_de, 2)}倍</dd></div>
        <div><dt>国債利回り</dt><dd>{Object.entries(i.bonds).map(([k, v]) => `${k}${num(v[0], 2)}%`).join("、")}。出典は財務省、FRED、Trading Economics（中国）</dd></div>
      </dl>
    </section>
  );
}

/** ROIC を利益率と回転率に分ける。前期差は中間の値で掛けるため、2つの効果の和が差に一致する */
export function decompose(s: Summary, seg: Seg) {
  const at = (fy: number) => { const r = segment(s.capital, SEG_NAME[seg], fy)!, sales = segSales(s, seg, fy, "FY")! * 100; return { margin: r.nopat / sales, turn: sales / r.capital, roic: r.nopat / r.capital }; };
  const a = at(2025), b = at(2024);
  return { cur: a, prev: b, byMargin: (a.margin - b.margin) * ((a.turn + b.turn) / 2) * 1e4, byTurn: (a.turn - b.turn) * ((a.margin + b.margin) / 2) * 1e4, total: (a.roic - b.roic) * 1e4 };
}

function Drivers({ s }: { s: Summary }) {
  const c = s.capital, segs = ["auto", "fin", "all"] as const, d = segs.map((k) => decompose(s, k)), sbp = (x: number) => `${signed(x)}bp`;
  const cost = [c.auto_cases[0], c.finance_wacc];
  const line = (label: string, f: (x: (typeof d)[number]) => string, sum = false) => <tr className={sum ? "sum" : ""}><th scope="row">{label}</th>{d.map((x, i) => <td key={segs[i]} className="num">{f(x)}</td>)}</tr>;
  return (
    <section className="card">
      <h2>ROICは利益率と回転率、WACCは株主と負債に分けて見る</h2>
      <div className="pair">
        <div className="table-scroll"><table className="compare"><caption>ROIC = 利益率 × 回転率 <EvidenceTag kind="計算" /></caption><thead><tr><th scope="col">項目</th>{segs.map((k) => <th key={k} scope="col" className="num">{SEG_NAME[k]}</th>)}</tr></thead>
          <tbody>{line("NOPAT ÷ 売上高", (x) => rate(x.cur.margin, 2))}{line("売上高 ÷ 平均投下資本", (x) => `${num(x.cur.turn, 2)}回`)}{line("ROIC", (x) => rate(x.cur.roic, 2), true)}{line("前期のROIC", (x) => rate(x.prev.roic, 2))}{line("利益率による変化", (x) => sbp(x.byMargin))}{line("回転率による変化", (x) => sbp(x.byTurn))}{line("前期との差", (x) => sbp(x.total), true)}</tbody></table></div>
        <div className="table-scroll"><table className="compare"><caption>WACCの内訳 <EvidenceTag kind="試算" /></caption><thead><tr><th scope="col">項目</th><th scope="col" className="num">自動車</th><th scope="col" className="num">販売金融</th></tr></thead>
          <tbody>{([["株主資本の割合 × Ke", (x) => rate(x.equity * x.ke, 2)], ["負債の割合 ×（1 − 税率）× Kd", (x) => rate((1 - x.equity) * (1 - x.tax) * x.kd, 2)], ["WACC", (x) => rate(x.wacc, 2)]] as [string, (x: (typeof cost)[number]) => string][]).map(([k, f]) => <tr key={k} className={k === "WACC" ? "sum" : ""}><th scope="row">{k}</th>{cost.map((x, i) => <td key={i} className="num">{f(x)}</td>)}</tr>)}<tr><th scope="row">前期との差</th><td className="num none">未算定</td><td className="num none">未算定</td></tr></tbody></table>
          <p className="small">前期のWACCは、当時のβと資本構成を集めていないため計算していません。連結のWACCは、2つの事業を投下資本で加重した{rate(segment(c, "連結")!.wacc, 2)}です。</p></div>
      </div>
      <a className="go" href={href("genie", { ask: "black" })}>Genieに引き継ぐ <span aria-hidden="true">→</span></a>
    </section>
  );
}

export function Capital({ s, v }: { s: Summary; v: View }) {
  const c = s.capital, a = segment(c, "自動車")!;
  return (
    <>
      {v.fy !== c.fy && <p className="notice">{periodName(v.fy)}は計算していません。2026年3月期の通期を表示しています。</p>}
      <section className="card">
        <h2>自動車事業は、資本コストに年{abs(a.eva!)}届いていない</h2>
        <p>2026年3月期の自動車事業のROICは{rate(a.roic)}、WACCは{rate(a.wacc)}です。平均投下資本{oku(a.capital)}に、差の{num(Math.abs(a.spread!) * 100, 1)}ポイントを掛けた{abs(a.eva!)}が、株主と債権者の求める利益に対する不足額です。</p>
        <dl className="facts">
          <div><dt>ROIC <EvidenceTag kind="計算" /></dt><dd>{rate(a.roic)}</dd></div>
          <div><dt>WACC <EvidenceTag kind="試算" /></dt><dd>{rate(a.wacc)}</dd></div>
          <div><dt>差 <EvidenceTag kind="試算" /></dt><dd>{points(a.spread!)}</dd></div>
          <div><dt>WACCに届く営業利益 <EvidenceTag kind="試算" /></dt><dd>{oku(requiredOp(c))}</dd></div>
        </dl>
        <p>営業利益の実績は{oku(a.op)}なので、WACCに届くまで約{oku(requiredOp(c) - a.op)}の改善が必要です。</p>
      </section>
      <Drivers s={s} /><Segments c={c} /><Regions c={c} /><Countries c={c} /><Companies c={c} /><Wacc c={c} />
    </>
  );
}
