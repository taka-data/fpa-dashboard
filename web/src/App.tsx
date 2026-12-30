import { useCallback, useEffect, useMemo, useState } from "react";
import { type Actions, ActionsProvider } from "./components/Actions";
import { Measures } from "./components/Measures";
import { Shell, useScroll } from "./components/Shell";
import { type OpenSource, SourceDrawer, SourceProvider } from "./components/Source";
import { type AgendaItem, load, save } from "./lib/agenda";
import type { Timer } from "./lib/bench";
import type { SourceRef } from "./lib/cockpit";
import { loadSummary, type Summary } from "./lib/data";
import type { Answer } from "./lib/genie";
import { href, useView } from "./lib/view";
import { Agenda } from "./pages/Agenda";
import { Arch } from "./pages/Arch";
import { Bi } from "./pages/Bi";
import { Cockpit } from "./pages/Cockpit";
import { Genie } from "./pages/Genie";
import { Legacy } from "./pages/Legacy";
import { News } from "./pages/News";

export function App() {
  const v = useView();
  const [data, setData] = useState<Summary | null>(null), [error, setError] = useState<string | null>(null);
  const [refs, setRefs] = useState<SourceRef[] | null>(null), [past, setPast] = useState<Answer[]>([]), [pins, setPins] = useState<Answer[]>([]);
  const [items, setItems] = useState<AgendaItem[]>(() => load(localStorage)), [toast, setToast] = useState<{ text: string; item?: string } | null>(null);
  const [timer, setTimer] = useState<Timer | null>(null);
  useScroll(v, data !== null);
  const fetchData = useCallback(() => { setError(null); loadSummary().then(setData, (e: Error) => setError(e.message)); }, []);
  useEffect(fetchData, [fetchData]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 6000); return () => clearTimeout(t); }, [toast]);
  const open: OpenSource = useCallback((r) => setRefs(r), []);
  useEffect(() => { if (!save(localStorage, items)) setToast({ text: "ブラウザに保存できませんでした。ページを閉じると議案が消えます。" }); }, [items]);
  const remember = useCallback((a: Answer) => setPast((x) => (x[0]?.id === a.id ? x : [a, ...x.filter((y) => y.id !== a.id)].slice(0, 12))), []);
  const actions: Actions = useMemo(() => ({
    add: (item) => { setItems((x) => [item, ...x]); setToast({ text: "議案に追加しました。", item: item.id }); },
    pins, pin: (a) => setPins((x) => [...x.filter((y) => y.id !== a.id), a].slice(-4)), unpin: (id) => setPins((x) => x.filter((y) => y.id !== id)),
  }), [pins]);
  return (
    <SourceProvider value={open}><ActionsProvider value={actions}>
      <Shell s={data} v={v} count={items.length} failed={error !== null} timing={timer !== null} />
      {v.data === "demo" && <div className="watermark" aria-hidden="true" />}
      <main className="wrap">
        {v.data === "demo" && <p className="demo-note no-print"><strong>架空デモ</strong>　モデル企業の値は計算例です。日産自動車の実績や目標ではありません。</p>}
        {error ? <div className="alert" role="alert">データを読み込めませんでした。{error} <button type="button" className="outline" onClick={fetchData}>もう一度読み込む</button></div> : !data ? <p className="loading">読み込み中</p> : (
          <>
            {v.page === "news" && <News s={data} v={v} />}
            {v.page === "cockpit" && <Cockpit s={data} v={v} />}
            {v.page === "bi" && <Bi s={data} v={v} />}
            {v.page === "genie" && <Genie s={data} v={v} past={past} onAnswer={remember} />}
            {v.page === "agenda" && <Agenda s={data} v={v} items={items} onChange={setItems} />}
            {v.page === "arch" && <Arch s={data} v={v} items={items} />}
            {v.page === "legacy" && <Legacy s={data} timer={timer} onTimer={setTimer} />}
            {(v.page === "cockpit" || v.page === "genie") && v.data !== "plan" && <Measures s={data} v={v} />}
          </>)}
      </main>
      <footer className="wrap site-foot no-print">
        <p>公開情報だけを使った個人の分析です。日産自動車株式会社とは関係がなく、同社の見解を示すものでも、投資を勧めるものでもありません。</p>
        <p>差額は丸める前の金額から計算しています。{data && <>データ版 {data.version}（{data.built_at} 作成）</>}</p>
      </footer>
      <SourceDrawer refs={refs} onClose={() => setRefs(null)} />
      {toast && <div className="toast no-print" role="status">{toast.text}{toast.item && <a href={href("agenda", { item: toast.item })} onClick={() => setToast(null)}>議案を開く</a>}</div>}
    </ActionsProvider></SourceProvider>
  );
}
