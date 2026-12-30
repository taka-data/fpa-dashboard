import { useEffect, useState } from "react";
import { type Lap, loadLaps, result, saveLaps, type Task, TASKS, type Timer, type Way, WAYS } from "../lib/bench";
import type { Summary } from "../lib/data";
import { day, num, signed } from "../lib/format";
import { href } from "../lib/view";

const IR = "https://www.nissan-global.com/JP/IR/FINANCIAL_RESULTS/", RESULT = "https://www.nissan-global.com/JP/IR/PERFORMANCE/RESULT/", EDINET = "https://disclosure2.edinet-fsa.go.jp/";
const show = (x: number | null, n: number) => (x === null ? <span className="none">未計測</span> : <>{num(x)}秒<small>{n}回の中央値</small></>);

export function Legacy({ s, timer, onTimer }: { s: Summary; timer: Timer | null; onTimer: (t: Timer | null) => void }) {
  const [laps, setLaps] = useState<Lap[]>(() => loadLaps(localStorage)), [task, setTask] = useState<Task>(timer?.task ?? "find"), [way, setWay] = useState<Way>(timer?.way ?? "old"), [now, setNow] = useState(Date.now), start = timer?.start ?? null;
  useEffect(() => saveLaps(localStorage, laps), [laps]);
  useEffect(() => { if (start === null) return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [start]);
  const stop = () => { const sec = Math.round((Date.now() - start!) / 1000); onTimer(null); setLaps((x) => [...x, { task, way, sec, at: new Date().toISOString() }]); };
  const docs: [string, string, string, string, string?][] = [
    ["主要財務値推移", "Excel", "連結、事業別、所在地別の損益。四半期と通期", day(s.cockpit.basis_date), IR], ["台数データシート", "Excel", "仕向国別の輸出、国別の生産と販売", day(s.cockpit.sheet_date), IR], ["決算短信、決算報告、説明原稿、質疑応答", "PDF", "増減の要因、来期の予想、会社の説明", "2026年3月期 通期", IR], ["貸借対照表の事業別補足情報", "PDF", "自動車と販売金融の資産と負債", "2026年3月期 通期", IR],
    ["有価証券報告書（S100YH2B）", "PDF", "固定資産、社債、借入金、返済予定", "2026年3月期 通期", EDINET], ["販売・生産・輸出実績", "PDF、Excel", "月次の台数", `${s.monthly.months.at(-1)!.replace("-", "年")}月まで`, RESULT], ["2026年度 上期の決算", "ウェブ", s.facts.fy2026_h1.source, "2027年3月期 上期"], ...s.plan.forecast_fy2025.revisions.map((r): [string, string, string, string, string] => ["会社予想の修正", "ウェブ", r.source, day(r.published), r.url]),
  ];
  return (
    <div className="sections">
      <div className="page-head"><h1>今までの経営</h1>{history.length > 1 && <button type="button" className="outline" onClick={() => history.back()}>元の画面に戻る</button>}</div>
      <section className="card"><h2>決算資料を1つずつ開いて読む場合</h2><p>各画面と同じデータ版 {s.version} の元になった資料です。元の画面に戻ると、条件、読んでいた位置、編集中の議案はそのまま残っています。</p>
        <div className="table-scroll"><table className="stack"><thead><tr>{["資料", "形式", "読み取る内容", "時点", ""].map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
          <tbody>{docs.map(([n, f, w, d, u]) => <tr key={n + d}><th scope="row">{n}</th><td data-label="形式">{f}</td><td data-label="内容">{w}</td><td data-label="時点">{d}</td><td>{u && <a className="go" href={u} target="_blank" rel="noreferrer">公表元を開く <span aria-hidden="true">↗</span></a>}</td></tr>)}</tbody></table></div>
        <p className="small">原本は再配布していないため、公表元のページにつないでいます。社内の定型レポートは未接続です。</p></section>
      <section className="card"><h2>同じ作業にかかった時間を測る</h2><p>同じ数値を、2つの方法で探して測ります。差は、両方を測るまで表示しません。</p>
        <div className="filters">
          <label>作業<select value={task} disabled={start !== null} onChange={(e) => setTask(e.target.value as Task)}>{TASKS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>方法<select value={way} disabled={start !== null} onChange={(e) => setWay(e.target.value as Way)}>{WAYS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {start === null ? <button type="button" className="primary" onClick={() => { const t = Date.now(); setNow(t); onTimer({ task, way, start: t }); }}>計測を始める</button> : <><button type="button" className="primary" onClick={stop}>終わり</button><output>{num(Math.max(0, now - start) / 1000)}秒</output><button type="button" className="plain" onClick={() => onTimer(null)}>取り消す</button></>}
        </div>
        <div className="table-scroll"><table><thead><tr><th scope="col">作業</th><th scope="col" className="num">今までの方法</th><th scope="col" className="num">この画面</th><th scope="col" className="num">差</th></tr></thead>
          <tbody>{TASKS.map(([k, l]) => { const r = result(laps, k); return <tr key={k}><th scope="row">{l}</th><td className="num">{show(r.old, r.nOld)}</td><td className="num">{show(r.now, r.nNew)}</td><td className="num">{r.diff === null ? <span className="none">両方の計測が必要</span> : `${signed(r.diff)}秒`}</td></tr>; })}</tbody></table></div>
        <p className="small">記録はこのブラウザの中にだけ残ります。計測は、別の画面に移っても続きます。終わったらこのページに戻って「終わり」を押してください。{laps.length > 0 && <button type="button" className="link" onClick={() => setLaps((x) => x.slice(0, -1))}>最後の記録を取り消す</button>}</p>
        <p><a href={href("cockpit")}>この画面で数字を探す</a></p></section>
    </div>
  );
}
