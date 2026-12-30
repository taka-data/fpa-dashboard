import { useEffect, useState } from "react";
import { EvidenceTag } from "../charts/Figure";
import { Go } from "../components/Actions";
import { useSource } from "../components/Source";
import { type AgendaItem, edited, exported, type Field, FIELDS, regenerate, showValue, toDoc, toMarkdown, update } from "../lib/agenda";
import type { Summary } from "../lib/data";
import { day } from "../lib/format";
import { fileName, PPTX_TYPE, toPptx } from "../lib/pptx";
import { setView, type View } from "../lib/view";

type Change = (f: (items: AgendaItem[]) => AgendaItem[]) => void;
const stamp = (iso: string) => new Date(iso).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" });
const LABEL = Object.fromEntries(FIELDS) as Record<Field, string>;

/** 初期文に戻す前に、手で直した項目を並べて見せる */
function Diff({ it, onApply, onClose }: { it: AgendaItem; onApply: (keep: Field[]) => void; onClose: () => void }) {
  const list = edited(it), [keep, setKeep] = useState<Field[]>(list);
  return (
    <section className="issue" aria-label="手で直した項目">
      <h3>手で直した{list.length}項目を確かめる</h3><p>チェックを外した項目は、自動で作った文に戻ります。実際の決定事項は変わりません。</p>
      {list.map((k) => <label key={k} className="diff"><span><input type="checkbox" checked={keep.includes(k)} onChange={(e) => setKeep(e.target.checked ? [...keep, k] : keep.filter((x) => x !== k))} /> {LABEL[k]}を残す</span><del>{it.generated[k] || "（空欄）"}</del><ins>{it.text[k] || "（空欄）"}</ins></label>)}
      <div className="actions"><button type="button" className="primary" onClick={() => onApply(keep)}>この内容で作り直す</button><button type="button" className="outline" onClick={onClose}>やめる</button></div>
    </section>
  );
}

function Editor({ s, it, onEdit, onRemove }: { s: Summary; it: AgendaItem; onEdit: (f: (x: AgendaItem) => AgendaItem) => void; onRemove: () => void }) {
  const open = useSource(), [note, setNote] = useState<{ text: string; retry?: () => void } | null>(null), [manual, setManual] = useState<string | null>(null), [diff, setDiff] = useState(false), changed = edited(it), stale = !it.demo && it.dataVersion !== s.version;
  const copy = async () => {
    const md = toMarkdown(it);
    try { await navigator.clipboard.writeText(md); setManual(null); setNote({ text: `第${it.version}版をMarkdownでコピーしました。` }); onEdit((x) => exported(x, "Markdown")); }
    catch { setManual(md); setNote({ text: "クリップボードに書き込めませんでした。下の欄を選んでコピーしてください。議案はそのまま残っています。", retry: () => void copy() }); }
  };
  const pptx = () => {
    try {
      const d = toDoc(it), url = URL.createObjectURL(new Blob([toPptx(d)], { type: PPTX_TYPE })), a = document.createElement("a");
      a.href = url; a.download = fileName(d, it.version, "pptx"); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      setNote({ text: `第${it.version}版をPowerPointに出力しました（${d.pages.length}枚）。` }); onEdit((x) => exported(x, "PowerPoint"));
    } catch (e) { setNote({ text: `PowerPointを作れませんでした。${(e as Error).message}。議案はそのまま残っています。`, retry: pptx }); }
  };
  return (
    <div className="agenda-split">
      <aside className="card agenda-src" aria-label="採用した分析と原資料">
        <h2>採用した分析</h2>
        {it.refs.length ? <ul className="refs">{it.refs.map((r) => <li key={r.id}><b>{r.q}</b><span>{r.lead}</span><span className="small">結果ID {r.id}</span></li>)}</ul> : <p>前の版の議案のため、結果IDはありません。</p>}
        {it.rows.length > 0 && <div className="table-scroll"><table><caption>追加した時点の数値</caption><thead><tr><th scope="col">項目</th><th scope="col" className="num">値</th></tr></thead><tbody>{it.rows.map((r) => <tr key={r.key}><th scope="row">{r.label} <EvidenceTag kind={r.kind} /><small>{r.source}</small></th><td className="num">{showValue(r)}</td></tr>)}</tbody></table></div>}
        <h2>原資料</h2>
        {it.sources.length ? <ul className="refs">{it.sources.map((r) => <li key={r.title + r.loc}><button type="button" className="go" onClick={() => open([r])}>{r.title} <span aria-hidden="true">↗</span></button><span className="small">{r.doc}</span></li>)}</ul> : <p>{it.demo ? "架空の値のため、原資料はありません。" : "引用した資料はありません。"}</p>}
        <dl className="known"><div><dt>対象</dt><dd>{it.scope}</dd></div><div><dt>データ版</dt><dd>{it.dataVersion}{stale && <span className="bad">（いまは {s.version}）</span>}</dd></div><div><dt>資料基準日</dt><dd>{it.demo ? it.basis : day(it.basis)}</dd></div><div><dt>作成</dt><dd>{stamp(it.savedAt)}</dd></div></dl>
        {stale && <p className="notice">データが更新されています。この議案の数値は、追加した時点のままです。</p>}
        {it.exports.length > 0 && <><h2>出力の記録</h2><ul className="refs">{it.exports.slice(-5).reverse().map((e) => <li key={e.at + e.format}>第{e.version}版　{e.format}<span className="small">{stamp(e.at)}</span></li>)}</ul></>}
      </aside>
      <section className="card agenda-edit">
        <div className="row-between"><p><span className="state" data-state="wait">{it.type}</span>　第{it.version}版{changed.length > 0 && `、手で直した項目 ${changed.length}`}</p><button type="button" className="plain no-print" onClick={onRemove}>削除</button></div>
        {it.demo && <p className="demo-note">架空デモの議案です。出力にも「架空デモ」の透かしが入ります。</p>}
        <div className="actions no-print"><button type="button" className="outline" onClick={() => void copy()}>Markdownをコピー</button><button type="button" className="primary" onClick={pptx}>PowerPointを保存</button><button type="button" className="outline" disabled={!it.sources.length} onClick={() => open(it.sources)}>元データを参照</button><button type="button" className="outline" disabled={!changed.length} title={changed.length ? undefined : "手で直した項目はありません"} onClick={() => setDiff(!diff)}>初期文に作り直す</button></div>
        {note && <p className="notice no-print" role="status">{note.text}{note.retry && <button type="button" className="link" onClick={note.retry}>もう一度試す</button>}</p>}
        {manual && <textarea className="code no-print" readOnly rows={8} aria-label="Markdown" value={manual} onFocus={(e) => e.target.select()} />}
        {diff && changed.length > 0 && <Diff key={changed.join()} it={it} onClose={() => setDiff(false)} onApply={(keep) => { onEdit((x) => regenerate(x, keep)); setDiff(false); }} />}
        <div className="agenda-text">{FIELDS.map(([k, label]) => (
          <label key={k} data-field={k}><span>{label}{changed.includes(k) && <small>編集済み</small>}</span>
            <textarea className="no-print" rows={1} maxLength={1000} placeholder={k === "decided" ? "会議のあとに記入します。自動では入力しません" : "未設定"} value={it.text[k]} onChange={(e) => onEdit((x) => update(x, k, e.target.value))} /><span className="print-only">{it.text[k] || "未設定"}</span></label>))}</div>
        <p className="small">数値と出典は、追加した時点のまま固定しています。文を直しても、別の条件に切り替えても変わりません。</p>
      </section>
    </div>
  );
}

export function Agenda({ s, v, items, onChange }: { s: Summary; v: View; items: AgendaItem[]; onChange: Change }) {
  const [removed, setRemoved] = useState<{ item: AgendaItem; at: number } | null>(null), it = items.find((x) => x.id === v.item) ?? items[0];
  // 開いている議案を URL に残し、元の画面から戻ったときに同じ議案を開く
  useEffect(() => { if (it && v.item !== it.id) setView({ item: it.id }); }, [it, v.item]);
  return (
    <div className="sections">
      <div className="page-head"><h1>議案の作成</h1></div>
      {removed && <p className="notice" role="status">議案「{removed.item.text.title}」を削除しました。<button type="button" className="link" onClick={() => { onChange((x) => [...x.slice(0, removed.at), removed.item, ...x.slice(removed.at)]); setRemoved(null); }}>元に戻す</button></p>}
      {!it ? <section className="card"><h2>議案はまだありません</h2><p>優先して確認する事項、施策の比較、Genieの回答から作れます。使った数値、条件、データ版は、追加した時点のまま固定されます。</p>
        <p className="foot-links"><Go page="cockpit" patch={{ sim: "wacc" }}>施策を比べる</Go><Go page="genie">Genieで調べる</Go></p></section> : <>
        {items.length > 1 && <label className="field"><span>議案（{items.length}件）</span><select value={it.id} onChange={(e) => setView({ item: e.target.value })}>{items.map((x) => <option key={x.id} value={x.id}>{x.demo ? "［架空デモ］" : ""}{x.text.title || "（件名なし）"}　{stamp(x.savedAt)}</option>)}</select></label>}
        <Editor key={it.id} s={s} it={it} onEdit={(f) => onChange((x) => x.map((y) => (y.id === it.id ? f(y) : y)))} onRemove={() => { setRemoved({ item: it, at: items.indexOf(it) }); onChange((x) => x.filter((y) => y.id !== it.id)); }} /></>}
      <p className="small no-print">議案はこのブラウザの中にだけ保存されます。</p>
    </div>
  );
}
