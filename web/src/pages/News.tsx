import { useMemo, useState } from "react";
import { EvidenceTag } from "../charts/Figure";
import { Go, NoDemo, Unconnected } from "../components/Actions";
import { useSource } from "../components/Source";
import type { Summary } from "../lib/data";
import { day, num, signed } from "../lib/format";
import { match } from "../lib/genie";
import { type Event, events, UNCONNECTED } from "../lib/news";
import { CATS, href, setView, type View } from "../lib/view";

const date = (d: string) => (/^\d{4}-\d{2}(-\d{2})?$/.test(d) ? day(d) : d);
const amount = (e: Event) => (e.amount === null ? "未算定" : `${signed(e.amount, Number.isInteger(e.amount) ? 0 : 1)}億円`);

/** Genie に渡す質問。書き換えられた文が登録済みの質問に当てはまらなければ、そのまま渡して Genie 側で伝える */
function DeepDive({ e, v }: { e: Event; v: View }) {
  const [text, setText] = useState(e.question), hit = match(text, e.ask.region ?? v.region)[0];
  const patch: Partial<View> = { ask: hit?.ask ?? e.ask.ask, region: hit?.region ?? e.ask.region ?? v.region, q: text, ev: e.id, fy: 2025, period: "FY", data: "public" };
  return (
    <section><h3>Genieで深掘り</h3>
      <textarea className="prose" rows={2} aria-label="Genieに渡す質問" value={text} onChange={(x) => setText(x.target.value)} maxLength={300} />
      <a className="primary" href={href("genie", patch)}>この質問をGenieで開く</a></section>
  );
}

function Detail({ e, v }: { e: Event; v: View }) {
  const open = useSource();
  return (
    <article className="card news-detail">
      <button type="button" className="go back" onClick={() => setView({ ev: "" })}><span aria-hidden="true">←</span> 一覧に戻る</button>
      <h2>{e.head}</h2>
      <dl className="meta"><div><dt>対象期</dt><dd>{e.period}</dd></div><div><dt>発生</dt><dd>{e.happened}</dd></div><div><dt>公表</dt><dd>{date(e.published)}</dd></div><div><dt>対象</dt><dd>{e.org}</dd></div><div><dt>区分</dt><dd><EvidenceTag kind={e.kind} /></dd></div><div><dt>確度</dt><dd>{e.certainty}</dd></div></dl>
      <section><h3>結論</h3><p className="answer">{e.conclusion}</p></section>
      <section><h3>何が起きたか</h3><ul>{e.what.map((w) => <li key={w}>{w}</li>)}</ul></section>
      <section><h3>当社への影響</h3><dl className="known">{e.impact.map(([k, x]) => <div key={k}><dt>{k}</dt><dd className={/^未/.test(x) ? "none" : ""}>{x}</dd></div>)}</dl><p className="small">金額: {amount(e)}（{e.amountNote}）</p></section>
      <section><h3>根拠データ</h3><ul className="refs">{e.sources.map((r) => <li key={r.title + r.loc}><button type="button" className="go" onClick={() => open([r])}>{r.title} <span aria-hidden="true">↗</span></button><span className="small">{r.doc}、{r.loc.split("\n")[0]}</span></li>)}</ul></section>
      <DeepDive key={e.id} e={e} v={v} />
      {e.link && <Go page={e.link.page} patch={e.link.patch}>{e.link.label}</Go>}
    </article>
  );
}

export function News({ s, v }: { s: Summary; v: View }) {
  const all = useMemo(() => events(s), [s]);
  if (v.data === "demo") return <NoDemo what="ニュース" />;
  const list = all.filter((e) => e.cat === v.cat), cur = list.find((e) => e.id === v.ev), shown = cur ?? list[0], gap = UNCONNECTED.filter((u) => u.cat === v.cat);
  const item = (e: Event) => (
    <li key={e.id}><button type="button" aria-pressed={e.id === shown?.id} data-picked={cur !== undefined} onClick={() => setView({ ev: e.id })}>
      <span className="news-meta"><EvidenceTag kind={e.kind} /> {e.period}</span><b>{e.head}</b><span className="news-meta"><span className={e.amount === null ? "none" : ""}>影響額 {amount(e)}</span><span>公表 {date(e.published)}</span></span></button></li>
  );
  const known = list.filter((e) => e.amount !== null), unknown = list.filter((e) => e.amount === null);
  return (
    <div className="sections">
      <div className="page-head"><h1>ニュース</h1></div>
      <div className="subnav" role="tablist" aria-label="分類">{CATS.map(([k, l]) => { const n = all.filter((e) => e.cat === k).length; return <button key={k} type="button" role="tab" aria-selected={k === v.cat} onClick={() => setView({ cat: k, ev: "" })}>{l}<span className="count">{n || "未接続"}</span></button>; })}</div>
      <div className="news-split" data-picked={cur !== undefined}>
        <div className="news-side">
          {known.length > 0 && <section><h2>影響額の大きい順</h2><ol className="news-list">{known.map(item)}</ol></section>}
          {unknown.length > 0 && <section><h2>要調査（影響額が未算定）</h2><ol className="news-list">{unknown.map(item)}</ol></section>}
          {gap.map((u) => <Unconnected key={u.what} title={u.what} tables={u.tables}><p>社内データにつないでいません。該当する事象が0件という意味ではありません。</p></Unconnected>)}
        </div>
        {shown ? <Detail e={shown} v={v} /> : <section className="card news-detail"><p>公開資料から作れる記事はありません。左の表をつなぐと、ここに表示できます。</p></section>}
      </div>
      <p className="small">決裁待ちと期限の情報が無いため、影響額の大きい順、次に公表日の新しい順に並べています。同じ出来事の報道は1件にまとめています（全{num(all.length)}件）。</p>
    </div>
  );
}
