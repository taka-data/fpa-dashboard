import type { Summary } from "../lib/data";
import { day, num } from "../lib/format";

export function Quality({ s }: { s: Summary }) {
  const total = s.checks.reduce((a, c) => a + c.n, 0), issues = s.checks.filter((c) => c.status !== "ok");
  const i = s.capital.inputs;
  const groups = [...new Set(s.checks.map((c) => c.category))];
  return (
    <>
      <section className="card">
        <h2>発行元の資料にあった不一致</h2>
        <p>{s.checks.length}種類、延べ{num(total)}件の検算をデータ更新のたびに実行しています。</p>
        {issues.map((c) => <div key={c.check_name} className="issue"><h3>{c.check_name}</h3><p>{c.detail}（{/台数/.test(c.category + c.check_name) ? "台" : c.check_name.includes("億円") ? "億円" : "百万円"}）</p><p>{c.note}。</p></div>)}
      </section>
      <section className="card">
        <h2>すべての検算</h2>
        <div className="table-scroll tall" tabIndex={0} role="region" aria-label="検算の一覧">
          <table><thead><tr><th>検算</th><th className="num">件数</th><th className="num">不一致</th><th>結果</th></tr></thead>
            {groups.map((g) => <tbody key={g}><tr className="group-row"><th colSpan={4} scope="colgroup">{g}</th></tr>
              {s.checks.filter((c) => c.category === g).map((c) => <tr key={c.check_name}><td>{c.check_name}</td><td className="num">{num(c.n)}</td><td className="num">{c.failures}</td>
                <td><span className="status" data-ok={c.status === "ok"}>{c.status === "ok" ? "✓ 一致" : "! 発行元の不一致"}</span></td></tr>)}</tbody>)}
          </table></div>
      </section>
      <section className="card">
        <h2>出典</h2>
        <ul>
          <li><a href="https://www.nissan-global.com/JP/IR/PERFORMANCE/RESULT/">日産自動車「販売・生産・輸出実績」</a> 月次のPDFとExcel、2017年4月〜2026年11月</li>
          <li><a href="https://www.nissan-global.com/JP/IR/FINANCIAL_RESULTS/">日産自動車 決算関連資料</a> 2025年度通期の決算短信、決算報告、主要財務値推移、台数データシート、貸借対照表の事業別補足情報</li>
          <li>{s.facts.fy2026_h1.source}</li>
          <li>会社予想の修正: {s.plan.forecast_fy2025.revisions.map((r, i) => <span key={r.url}>{i > 0 && "、"}<a href={r.url}>{r.source}</a></span>)}</li>
          <li><a href="https://disclosure2.edinet-fsa.go.jp/">EDINET</a> 有価証券報告書。日産自動車（2026年3月期 S100YH2B、2025年3月期 S100W2UQ）、日産フィナンシャルサービス（S100YNAF）、日産車体（S100YGCO）</li>
          <li><a href={i.beta.url}>{i.beta.source}</a>、<a href="https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/ctryprem.html">{s.capital.sources.country_risk}</a></li>
          <li>国債利回りと為替: <a href="https://www.mof.go.jp/jgbs/reference/interest_rate/">財務省 国債金利情報</a>、<a href="https://fred.stlouisfed.org/series/DGS10">FRED</a>、<a href="https://tradingeconomics.com/china/government-bond-yield">Trading Economics（中国）</a></li>
          <li><a href={i.credit.url}>{i.credit.source}</a></li>
        </ul>
        <p>画面上部の資料更新日 {day(s.cockpit.basis_date)} は、主要財務値推移（Excel）の最終更新日です。台数データシートの最終更新日は {day(s.cockpit.sheet_date)} です。</p>
        <p>原本のPDFとExcelは再配布していません。このサイトの数値は原本から抽出・加工したもので、各行に抽出元のファイル名を残しています。</p>
        <h3>台数データの扱い</h3>
        <ul>
          <li>同じ月の数値は、後の資料で改定されます。最も新しい資料の値を採用し、改定の履歴も残しています。</li>
          <li>途中で廃止された地域区分は、二重計上を避けるため、月ごとに1つの資料から揃えて取得します。</li>
          <li>中国と台湾は、通期の公表値では1〜12月の集計です。このサイトの月次は実際の月で集計しているため、年度の合計は公表値と一致しません。</li>
        </ul>
      </section>
    </>
  );
}
