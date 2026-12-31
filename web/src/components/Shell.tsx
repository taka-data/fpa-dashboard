import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { unitName } from "../lib/cockpit";
import type { Summary } from "../lib/data";
import { day } from "../lib/format";
import { type Dataset, DATASETS, href, MAIN, type Page, parse, type Period, type Seg, SEGS, setView, type Unit, type View, YEARS } from "../lib/view";

type Cond = "fy" | "period" | "seg" | "unit";
/** その画面の数値に反映される条件。反映されない条件は選べないようにして、効いていると誤解されるのを防ぐ */
export function uses(v: View): Cond[] {
  if (v.data !== "public") return [];
  if (v.page === "cockpit") return ["fy", "period", "seg", "unit"];
  if (v.page === "genie") return v.mode === "sql" ? [] : ["fy", "period", "seg", "unit"];
  if (v.page !== "bi") return [];
  return ({ perf: ["seg", "unit"], variance: ["fy", "period"], capital: ["fy"], flows: ["fy", "period"], funding: ["unit"], causal: [] } satisfies Record<View["tab"], Cond[]>)[v.tab];
}

const PAGE_NAME = (p: Page) => (p === "legacy" ? "今までの経営" : MAIN.find(([k]) => k === p)![1]);
/** 選んだ期間の資料が公表された日 */
const docDate = (s: Summary, v: View) => (v.data === "demo" ? "—" : v.fy === 2026 ? day(s.plan.forecast_fy2026.confirmed) : day(s.cockpit.basis_date));

function Conditions({ v }: { v: View }) {
  const [open, setOpen] = useState(false); // 狭い画面でだけ使う
  const on = uses(v), demo = v.data === "demo";
  const pick = (k: Cond, label: string, value: string, options: [string, string][], change: (x: string) => void): ReactNode => (
    <label key={k}><span>{label}</span><select value={value} disabled={!on.includes(k)} title={on.includes(k) ? undefined : "この画面の数値には反映されません"} onChange={(e) => change(e.target.value)}>{options.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
  );
  const periods: [string, string][] = v.fy === 2026 ? [["H1", "上期"]] : v.fy === 2025 ? [["FY", "通期"], ...[1, 2, 3, 4].map((q): [string, string] => [`Q${q}`, `第${q}四半期`])] : [["FY", "通期"]];
  const dataName = DATASETS.find(([k]) => k === v.data)![1];
  return (
    <div className="conditions" data-open={open}>
      <button type="button" className="cond-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><span>{demo ? "モデル企業" : `${v.fy + 1}年3月期／${SEGS.find(([k]) => k === v.seg)![1]}`}／{dataName}</span><span>条件 <span aria-hidden="true">{open ? "▴" : "▾"}</span></span></button>
      <div className="cond-body">
        <div className="fixed"><span>会社</span><b>{demo ? "モデル企業" : "日産自動車 7201"}</b></div>
        {pick("fy", "対象期", demo ? "x" : String(v.fy), demo ? [["x", "架空の期間"]] : YEARS.map((y) => [String(y), `${y + 1}年3月期${y === 2026 ? "（進行中）" : ""}`]), (x) => setView({ fy: Number(x), period: "FY" }))}
        {pick("period", "集計期間", demo ? "FY" : v.period, demo ? [["FY", "1年間"]] : periods, (x) => setView({ period: x as Period }))}
        {pick("seg", "事業", v.seg, SEGS.map(([a, b]) => [a, b]), (x) => setView({ seg: x as Seg }))}
        {pick("unit", "評価通貨", v.unit, (Object.keys(unitName) as Unit[]).map((u) => [u, `円（${unitName[u]}）`]), (x) => setView({ unit: x as Unit }))}
        <label><span>データ区分</span><select value={v.data} onChange={(e) => setView({ data: e.target.value as Dataset })}>{DATASETS.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
      </div>
    </div>
  );
}

const company = (v: View) => (v.data === "demo" ? "モデル企業" : "日産自動車");

export function Shell({ s, v, count, failed, timing }: { s: Summary | null; v: View; count: number; failed: boolean; timing: boolean }) {
  const demo = v.data === "demo";
  return (
    <header className="no-print">
      <div className="site-head"><div className="wrap">
        <a className="brand" href={href("cockpit")}>{company(v)}<span aria-hidden="true">｜</span><span>{PAGE_NAME(v.page)}</span></a>
        <div className="head-info">
          <a href={href("legacy")} aria-current={v.page === "legacy" ? "page" : undefined}>今までの経営{timing && <span className="count">計測中</span>}</a>
          {s && <><span>資料更新日 {docDate(s, v)}</span><span>市場データ観測日 {demo ? "—" : "2026.03.31"}</span></>}
          <a href={href("arch")}>接続状態 <span className="state" data-state={failed ? "bad" : demo ? "none" : "ok"}>{failed ? "読み込み失敗" : demo ? "架空の値" : "公開データのみ"}</span></a>
        </div>
      </div></div>
      <div className="wrap"><Conditions v={v} /></div>
      <div className="tabs"><nav className="wrap" aria-label="画面">{MAIN.map(([k, l]) => <a key={k} href={href(k)} aria-current={v.page === k ? "page" : undefined}>{l}{k === "agenda" && count > 0 && <span className="count">{count}</span>}</a>)}</nav></div>
    </header>
  );
}

/** 画面が変わったときだけ上に戻す。戻る・進むのときは、離れたときの位置に戻す */
export function useScroll(v: View, ready: boolean) {
  useEffect(() => {
    history.scrollRestoration = "manual";
    const seen = new Map<string, number>(), key = (hash: string) => { const x = parse(hash); return `${x.page}/${x.tab}/${x.mode}`; };
    const on = (e: HashChangeEvent) => {
      const from = new URL(e.oldURL).hash, moved = key(from) !== key(location.hash);
      if (moved) seen.set(key(from), scrollY);
      const back = history.state?.seen === true;
      history.replaceState({ seen: true }, "");
      if (moved) { const y = back ? seen.get(key(location.hash)) ?? 0 : 0; requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, y))); }
    };
    history.replaceState({ seen: true }, "");
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useLayoutEffect(() => {
    document.title = `${PAGE_NAME(v.page)}｜${company(v)}｜上場企業の経営分析（非公式）`;
    // 狭い画面では、選択中のタブが見える位置まで横に送る
    for (const tab of document.querySelectorAll<HTMLElement>(".tabs [aria-current], .subnav [aria-current]")) tab.parentElement!.scrollLeft = tab.offsetLeft - innerWidth / 3;
  }, [v.page, v.tab, v.data, ready]);
}
