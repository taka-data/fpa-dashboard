import { DataTable } from "../charts/Figure";
import { useSource } from "../components/Source";
import type { AgendaItem } from "../lib/agenda";
import { segmentSources, waccSource } from "../lib/capital";
import { HIST_DOC, lines, lineSource, type SourceRef } from "../lib/cockpit";
import type { Summary } from "../lib/data";
import { num } from "../lib/format";
import { events } from "../lib/news";
import { href, type View } from "../lib/view";
import { Quality } from "./Quality";

/** 仕様の論理名と、いまの実装との対応 */
const CONTRACT: [string, string, "実データ" | "一部" | "未接続"][] = [
  ["dim_source", "各数値に付けた出典（資料、ページやセル、期間、単位）", "実データ"], ["fact_performance", "financials、forecasts、monthly、monthly_revisions。社内計画と着地見込は無い", "一部"], ["fact_trade", "exports_by_country、market_volumes。車種別、原産地、課税価格は無い", "一部"],
  ["fact_funding", "bonds、borrowings、debt_maturity。契約別の条件と見積は無い", "一部"], ["fact_market", "data/reference/capital.json（2026年3月末の1時点）", "実データ"], ["vw_capital", "roic_segments、roic_regions、roic_finance、roic_companies、wacc_countries", "実データ"],
  ["event_evidence", "公開資料から作った記事。受注や設備の記録は無い", "一部"], ["analysis_snapshot", "結果ID、質問、条件、データ版、式の版。ブラウザの中だけに保存", "実データ"], ["agenda_revision", "議案の版、本文、決定事項、出力履歴。ブラウザの中だけに保存", "実データ"],
];
const state = (x: string) => (x === "実データ" || x === "実行済み" ? "ok" : x === "未接続" ? "none" : "wait");

export function Arch({ s, v, items }: { s: Summary; v: View; items: AgendaItem[] }) {
  const open = useSource(), t = s.tables, sum = (...k: string[]) => k.reduce((a, x) => a + (t[x] ?? 0), 0), n = s.checks.reduce((a, c) => a + c.n, 0), bad = s.checks.filter((c) => c.status !== "ok").length, c = s.cockpit;
  const stages: { name: string; what: string; tables: string; rows: string; check: string; used: string; state: string }[] = [
    { name: "資料取込", what: "公開されたPDFとExcelから、数値を抜き出す", tables: "monthly、us_models、financials、exports_by_country、market_volumes", rows: `${num(sum("monthly", "us_models", "financials", "exports_by_country", "market_volumes"))}行`, check: "合計と内訳、四半期と通期の一致", used: "—", state: "実データ" },
    { name: "定義の統一", what: "地域、期間、単位をそろえ、改定された値を1つに決める", tables: "monthly_revisions、waterfall、forecasts、bonds、borrowings、debt_maturity", rows: `${num(sum("monthly_revisions", "waterfall", "forecasts", "bonds", "borrowings", "debt_maturity"))}行`, check: "資料どうしの一致", used: "—", state: "実データ" },
    { name: "計算処理", what: "ROIC、WACC、関税の影響の推定", tables: "roic_*、wacc_countries、causal_*", rows: `${num(sum("roic_segments", "roic_regions", "roic_finance", "roic_companies", "wacc_countries", "causal_summary", "causal_path", "causal_placebo"))}行`, check: "地域の合計と開示値、発行元の割引率との比較", used: "経営コックピット、BI", state: "実データ" },
    { name: "共通ビュー", what: "全画面が読む1つの要約と、同じ中身のDuckDBファイル", tables: "summary.json、nissan.duckdb", rows: `${num(Object.keys(t).length)}表`, check: `${num(s.checks.length)}種類、延べ${num(n)}件`, used: "全画面", state: "実データ" },
    { name: "BI、Genie、施策の比較", what: "画面と、登録済みの回答。SQLはブラウザの中で実行", tables: "同上", rows: "—", check: "SQLの結果と画面の値を照合", used: "BI、Genie", state: "実データ" },
    { name: "議案", what: "結果IDとデータ版を固定して保存", tables: "ブラウザの保存領域", rows: `${num(items.length)}件`, check: "MarkdownとPowerPointを同じ内容から作成", used: "議案の作成", state: "実データ" },
    { name: "社内データ", what: "計画、受注、設備、調達契約、見積", tables: "—", rows: "未取得", check: "—", used: "—", state: "未接続" },
  ];
  const loc = lines(c, { basis: "location", fy: 2025, period: "FY" })!, hist: SourceRef = { title: "連結営業利益", doc: `${HIST_DOC}（${c.docs.hist}）`, loc: "18行「営業利益」", period: "2026年3月期 通期", unit: "百万円", kind: "実績" }, tariff = events(s).find((e) => e.id === "tariff")!;
  const trace: [string, string, string, SourceRef[]][] = [
    ["連結営業利益 580.05億円", "financials", "経営コックピット、BI 業績・予実、BI 利益増減", [hist]], ["日本の営業利益の前期差 −1,283.47億円", "financials", "コックピット 前期比増減、ニュース、Genie", [lineSource(c, { ...v, fy: 2025, period: "FY", basis: "location" }, loc.filter((r) => r.name === "日本"))]],
    ["関税の影響 −2,860億円", "waterfall", "ニュース、BI 利益増減、Genie", [tariff.sources[0]]], ["日本 → 米国の輸出 96,455台", "exports_by_country", "ニュース、BI 国・商流、Genie", [tariff.sources[1]]],
    ["自動車のROIC −5.46%", "roic_segments", "コックピット 資本効率、BI 資本効率、Genie、議案", segmentSources(s.capital)], ["自動車のWACC 8.97%", "roic_segments", "コックピット 資本効率、施策の比較、Genie、議案", [waccSource(s.capital)]],
  ];
  return (
    <div className="sections">
      <div className="page-head"><h1>アーキテクチャ</h1></div>
      {v.data === "demo" && <p className="notice">架空デモの値は、画面の中で計算した例です。下の表は、公開実績のデータについてのものです。</p>}
      <section className="card">
        <h2>資料から議案まで、同じデータ版 {s.version} を使う</h2>
        <p>最終の作成は{s.built_at}、検算は{num(s.checks.length)}種類です。説明できない不一致が1件でもあれば作成を止め、前の版を残します。発行元の資料どうしの不一致は{num(bad)}種類あります。</p>
        <div className="table-scroll"><table className="stack"><thead><tr>{["段階", "対象の表", "件数", "品質検査", "利用する画面", "接続"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{stages.map((x) => <tr key={x.name}><th scope="row">{x.name}<small>{x.what}</small></th><td data-label="対象の表">{x.tables}</td><td data-label="件数">{x.rows}</td><td data-label="品質検査">{x.check}</td><td data-label="利用する画面">{x.used}</td><td data-label="接続"><span className="state" data-state={state(x.state)}>{x.state}</span></td></tr>)}</tbody></table></div>
        <p className="small">Databricks、R2、社内システムには接続していません。公開資料から作ったファイルを、そのまま配信しています。Genieの回答は登録済みのもので、生成AIは使っていません。回答を作る部分は、あとでLLMに差し替えられるように分けてあります。</p>
      </section>
      <section className="card">
        <h2>数値から元の資料をたどる</h2>
        <div className="table-scroll"><table className="stack"><thead><tr>{["画面の数値", "表", "使っている画面", "元の資料"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{trace.map(([k, tb, used, refs]) => <tr key={k}><th scope="row">{k}</th><td data-label="表"><code>{tb}</code></td><td data-label="使っている画面">{used}</td><td><button type="button" className="go" onClick={() => open(refs)}>元の資料を開く <span aria-hidden="true">↗</span></button></td></tr>)}</tbody></table></div>
      </section>
      <section className="card">
        <h2>データの受け渡しの決まり</h2>
        <div className="table-scroll"><table className="stack"><thead><tr><th scope="col">仕様の名前</th><th scope="col">いまの実装</th><th scope="col">状態</th></tr></thead><tbody>{CONTRACT.map(([k, x, st]) => <tr key={k}><th scope="row"><code>{k}</code></th><td data-label="実装">{x}</td><td data-label="状態"><span className="state" data-state={state(st)}>{st}</span></td></tr>)}</tbody></table></div>
        <h3>表ごとの件数</h3>
        <DataTable columns={["表", "行数"]} rows={Object.entries(t).map(([k, x]) => [k, num(x)])} />
        <p><a href={href("genie", { mode: "sql" })}>この表にSQLで問い合わせる</a></p>
      </section>
      <Quality s={s} />
    </div>
  );
}
