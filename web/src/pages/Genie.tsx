import { type FormEvent, lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { DataTable, EvidenceTag } from "../charts/Figure";
import { Go, NoPlan, useActions } from "../components/Actions";
import { useSource } from "../components/Source";
import { fromAnswer } from "../lib/agenda";
import type { Summary } from "../lib/data";
import type { Result } from "../lib/db";
import { day, num } from "../lib/format";
import { type Answer, type Candidate, DEMO_ASKS, type Expect, question, suggestions } from "../lib/genie";
import { events } from "../lib/news";
import { responder } from "../lib/responder";
import { type AskId, here, href, REGIONS, setView, type View } from "../lib/view";

// DuckDB 本体を含むため、開いたときだけ読み込む
const Explorer = lazy(() => import("./Explorer"));

type Run = { id: string; state: "running" } | { id: string; state: "done"; res: Result } | { id: string; state: "error"; message: string };
const near = (r: Result, e: Expect): boolean => { const x = r.rows[e.row]?.[e.col]; return typeof x === "number" && Math.abs(x - e.value) <= e.tol + 1e-9; };

function Sql({ a, run, onRun }: { a: Answer; run: Run | null; onRun: () => void }) {
  if (!a.sql) return (
    <>
      <p><span className="state" data-state="none">SQLなし</span> {a.calc ? "この回答は、下の式と入力値で計算しています。" : "この質問は、SQLで取り出すデータがありません。"}</p>
      {a.calc && <pre className="code">{a.calc}</pre>}
    </>);
  const mine = run?.id === a.id ? run : null;
  return (
    <>
      <p aria-live="polite">{!mine ? <span className="state" data-state="wait">未実行</span> : mine.state === "running" ? <span className="state" data-state="wait">実行中</span> : mine.state === "error" ? <span className="state" data-state="bad">失敗</span> : <><span className="state" data-state="ok">実行済み</span> {num(mine.res.rows.length)}行、{num(mine.res.ms)}ミリ秒</>}</p>
      <pre className="code">{a.sql}</pre>
      <button type="button" className="outline" disabled={mine?.state === "running"} onClick={onRun}>{mine ? "もう一度実行" : "ブラウザ内で実行"}</button>
      {mine?.state === "error" && <p className="alert">{mine.message}</p>}
      {mine?.state === "done" && <>
        {a.expect && <ul className="expect">{a.expect.map((e) => { const ok = near(mine.res, e); return <li key={e.label} data-ok={ok}>{ok ? "✓ 一致" : "! 不一致"}　{e.label}</li>; })}</ul>}
        <DataTable columns={mine.res.columns} rows={mine.res.rows.slice(0, 20).map((r) => r.map((x, j) => (x === null ? "—" : typeof x === "number" && mine.res.columns[j] !== "fiscal_year" ? x.toLocaleString("ja-JP", { maximumFractionDigits: 2 }) : String(x))))} /></>}
      {a.calc && <><h3>計算式と入力値</h3><pre className="code">{a.calc}</pre></>}
    </>
  );
}

const SIDE = [["sql", "実行SQL"], ["data", "根拠データ"], ["premise", "前提"], ["source", "出典"]] as const;
function Side({ s, a }: { s: Summary; a: Answer }) {
  const open = useSource(), [tab, setTab] = useState<(typeof SIDE)[number][0]>("sql"), [run, setRun] = useState<Run | null>(null), demo = a.version === "架空デモ";
  const exec = async () => {
    setRun({ id: a.id, state: "running" });
    try { const { query } = await import("../lib/db"), res = await query(a.sql!); setRun({ id: a.id, state: "done", res }); }
    catch (e) { setRun({ id: a.id, state: "error", message: `SQLを実行できませんでした。${(e as Error).message}` }); }
  };
  const tables = Object.entries(s.tables).filter(([t]) => a.sql && new RegExp(`\\b${t}\\b`).test(a.sql)), rows = run?.id === a.id && run.state === "done" ? run.res.rows.length : null;
  const body: Record<typeof tab, ReactNode> = {
    sql: <Sql a={a} run={run} onRun={() => void exec()} />,
    data: <><dl className="known">
      <div><dt>対象</dt><dd>{a.scope}</dd></div><div><dt>データ版</dt><dd>{a.version}</dd></div><div><dt>確認日</dt><dd>{demo ? "—" : day(s.built_at.slice(0, 10))}</dd></div>
      {tables.map(([t, n]) => <div key={t}><dt>表</dt><dd><code>{t}</code>（全{num(n)}行{rows !== null && `、取り出し ${num(rows)}行`}）</dd></div>)}<div><dt>結果ID</dt><dd>{a.id}</dd></div></dl>
      {a.facts.length > 0 && <dl className="facts-list">{a.facts.map((f) => <div key={f.label}><dt>{f.label} <EvidenceTag kind={f.kind} /></dt><dd>{f.value}</dd></div>)}</dl>}</>,
    premise: a.assumptions.length ? <ul>{a.assumptions.map((x) => <li key={x}>{x}</li>)}</ul> : <p>置いた前提はありません。公表値と、その足し引きだけです。</p>,
    source: a.sources.length ? <ul className="refs">{a.sources.map((r) => <li key={r.title + r.loc}><button type="button" className="go" onClick={() => open([r])}>{r.title} <span aria-hidden="true">↗</span></button><span className="small">{r.doc}、{r.period}</span></li>)}</ul> : <p>{demo ? "架空の値のため、出典はありません。" : "引用した資料はありません。"}</p>,
  };
  return (
    <aside className="card genie-side" aria-label="回答の根拠">
      <div className="subnav" role="tablist" aria-label="根拠の種類">{SIDE.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={k === tab} onClick={() => setTab(k)}>{l}</button>)}</div>
      {body[tab]}
    </aside>
  );
}

function Center({ s, a, changed }: { s: Summary; a: Answer; changed: [string, string] | null }) {
  const { add, pin, pins } = useActions(), pinned = pins.some((p) => p.id === a.id);
  return (
    <article className="card genie-answer" aria-live="polite">
      <div className="row-between"><p className="small"><span className="state" data-state="none">{responder.label}</span>　{a.scope}</p></div>
      {changed && <p className="notice" role="status">対象が変わりました。前の回答は{changed[0]}、この回答は{changed[1]}です。</p>}
      <h2>{a.q}</h2>
      <section><h3>結論</h3><p className="answer">{a.lead}</p></section>
      <section><h3>確認手順</h3><ol className="steps">{a.steps.map((x) => <li key={x}>{x}</li>)}</ol></section>
      {(a.table || a.facts.length > 0) && <section><h3>結果</h3>{a.table && <><p className="small">{a.table.caption}</p><DataTable columns={a.table.columns} rows={a.table.rows} /></>}
        {a.facts.length > 0 && <dl className="facts-list">{a.facts.map((f) => <div key={f.label}><dt>{f.label} <EvidenceTag kind={f.kind} /></dt><dd>{f.value}</dd></div>)}</dl>}</section>}
      <section><h3>反証と不足している情報</h3>{a.gaps.length ? <ul>{a.gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p>確認できる範囲では、ありません。</p>}
        {a.missing && <div className="table-scroll"><table><thead><tr><th scope="col">必要な表</th><th scope="col">1行の単位</th><th scope="col">分かること</th></tr></thead><tbody>{a.missing.map((m) => <tr key={m.table}><th scope="row">{m.table}</th><td>{m.keys}</td><td>{m.use}</td></tr>)}</tbody></table></div>}</section>
      <section><h3>次の操作</h3>
        <p className="foot-links">{a.nexts.map((x) => (x.page === "genie" ? <a key={x.label} className="go" href={here({ q: "", ...x.patch })}>{x.label} <span aria-hidden="true">→</span></a> : <Go key={x.label} page={x.page} patch={x.patch}>{x.label}</Go>))}</p>
        <div className="actions"><button type="button" className="outline" disabled={pinned} onClick={() => pin(a)}>{pinned ? "比較に追加済み" : "比較に追加"}</button><button type="button" className="outline" onClick={() => add(fromAnswer(s, a))}>議案に追加</button></div></section>
    </article>
  );
}

function Pins() {
  const { pins, unpin } = useActions();
  if (!pins.length) return null;
  return (
    <section className="card"><h2>比較に追加した回答</h2><p className="small">追加した時点の回答を固定しています。条件を変えても書き換わりません。</p>
      <div className="table-scroll"><table className="stack"><thead><tr>{["質問", "対象", "結論", "結果ID、データ版", ""].map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
        <tbody>{pins.map((p) => <tr key={p.id}><th scope="row">{p.q}</th><td data-label="対象">{p.scope}</td><td data-label="結論">{p.lead}</td><td data-label="結果ID">{p.id}<small>{p.version}</small></td><td><button type="button" className="plain" onClick={() => unpin(p.id)}>外す</button></td></tr>)}</tbody></table></div></section>
  );
}

export function Genie({ s, v, past, onAnswer }: { s: Summary; v: View; past: Answer[]; onAnswer: (a: Answer) => void }) {
  const [text, setText] = useState(v.q), [found, setFound] = useState<{ text: string; list: Candidate[] } | null>(null), [got, setGot] = useState<{ key: string; a: Answer } | null>(null), [changed, setChanged] = useState<[string, string] | null>(null), [fail, setFail] = useState<string | null>(null);
  const last = useRef<Answer | null>(null), latest = useRef(0), off = v.data === "plan" || v.mode === "sql";
  const key = [v.ask, v.region, v.fy, v.period, v.seg, v.unit, v.data, v.bp].join("|"), a = got?.key === key ? got.a : null; // 条件が変わったら、前の条件の回答は出さない
  useEffect(() => { setText(v.q); if (v.q) void responder.find(v.q, { s, v }).then((list) => setFound(list.length ? null : { text: v.q, list })); else setFound(null); }, [v.q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!v.q) { setFound(null); setText(""); } }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- 別の質問に移ったら、前の検索結果を残さない
  useEffect(() => {
    if (off) return;
    const id = ++latest.current;
    responder.answer({ s, v }).then((x) => {
      if (id !== latest.current) return; // 後から届いた古い回答を、いまの回答として見せない
      setChanged(last.current && last.current.scope !== x.scope ? [last.current.scope, x.scope] : null);
      last.current = x; setGot({ key, a: x }); setFail(null); onAnswer(x);
    }, (e: Error) => id === latest.current && setFail(e.message));
  }, [key, off]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    const list = await responder.find(t, { s, v });
    if (list.length === 1 && list[0].region === v.region) pick(list[0]); else setFound({ text: t, list });
  };
  const pick = (c: Candidate) => { setFound(null); setText(""); setView({ ask: c.ask, region: c.region, q: "", ...(c.bp ? { bp: c.bp } : {}) }); };
  const go = (ask: AskId) => { setFound(null); setText(""); setView({ ask, q: "" }); };
  const news = v.ev ? events(s).find((e) => e.id === v.ev) : undefined, demo = v.data === "demo", unknown = found !== null && found.list.length === 0 && found.text === v.q;
  const byRegion = !demo && ["change", "margin", "breakeven", "breakdown", "tariff", "roic"].includes(v.ask), bpAsk = v.ask === "wacc50" || v.ask === "kd50";
  return (
    <div className="sections">
      <div className="page-head"><h1>Genie データ分析</h1>
        <div className="segmented" role="group" aria-label="調べ方"><button type="button" aria-pressed={v.mode === ""} onClick={() => setView({ mode: "" })}>質問する</button><button type="button" aria-pressed={v.mode === "sql"} onClick={() => setView({ mode: "sql" })}>SQLで調べる</button></div></div>
      {v.mode === "sql" ? (demo ? <p className="notice">SQLで調べられるのは、公開実績のデータです。</p> : null) : null}
      {v.mode === "sql" ? <Suspense fallback={<p className="loading">読み込み中</p>}><Explorer /></Suspense> : v.data === "plan" ? <NoPlan /> : (
        <>
          <form className="ask" onSubmit={(e) => void submit(e)}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="例: WACCを50bp下げるには？" aria-label="質問" maxLength={300} /><button type="submit" className="primary">聞く</button></form>
          {news && <p className="notice">ニュース「{news.head}」から開いています。記事の対象は{news.period}、{news.org}、公表は{day(news.published)}です。{a && !demo && !a.scope.includes(news.period) && <strong>下の回答は、記事とは対象の期間が違います。</strong>}<a href={href("news", { cat: news.cat, ev: news.id })}>記事に戻る</a></p>}
          {found && <div className="found" role="status">{found.list.length ? <><p>「{found.text}」に近い、登録済みの質問です。</p>{found.list.map((c) => <button key={c.ask} type="button" className="outline" onClick={() => pick(c)}>{question(s, { ...v, bp: c.bp ?? v.bp }, c.ask, c.region)}{c.region !== v.region && <span>（対象を{c.region}に切り替え）</span>}</button>)}</> : <p>「{found.text}」に対応する、登録済みの回答がありません。左の質問から選んでください。</p>}</div>}
          <div className="genie">
            <nav className="card genie-nav" aria-label="質問">
              <h2>続けて聞く</h2><ul>{suggestions(v).map((id) => <li key={id}><button type="button" onClick={() => go(id)}>{question(s, v, id)}</button></li>)}</ul>
              <h2>よく使う質問</h2><ul>{(demo ? DEMO_ASKS : (["black", "wacc50", "kd50", "tariffRoute", "equipment"] as AskId[])).map((id) => <li key={id}><button type="button" aria-pressed={id === v.ask} onClick={() => go(id)}>{question(s, v, id)}</button></li>)}</ul>
              {past.length > 1 && <><h2>履歴</h2><ul className="past">{past.slice(1).map((p) => <li key={p.id}><details><summary>{p.q}</summary><p className="small">{p.scope}</p><p>{p.lead}</p></details></li>)}</ul></>}
            </nav>
            <div className="genie-main">
              {bpAsk && !unknown && <label className="field inline"><span>{v.ask === "wacc50" ? "WACCを下げる幅" : "借入金利が下がる幅"}</span><span className="field-in"><input type="number" min={1} max={1000} step={5} value={v.bp} onChange={(e) => { const x = Number(e.target.value); if (x >= 1 && x <= 1000) setView({ bp: x }); }} />bp</span></label>}
              {byRegion && !unknown && <div className="segmented" role="group" aria-label="地域">{REGIONS.map((r) => <button key={r} type="button" aria-pressed={r === v.region} onClick={() => setView({ region: r, q: "" })}>{r}</button>)}</div>}
              {fail ? <p className="alert">回答を作れませんでした。{fail}</p> : unknown ? null : !a ? <p className="loading">回答を用意しています</p> : <Center s={s} a={a} changed={changed} />}
            </div>
            {a && !unknown && <Side key={a.id} s={s} a={a} />}
          </div>
          <Pins />
          <p className="small">{responder.note}入力した文は外部に送られません。</p>
        </>)}
    </div>
  );
}
