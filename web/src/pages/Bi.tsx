import { NoDemo, NoPlan } from "../components/Actions";
import type { Summary } from "../lib/data";
import { BI_TABS, href, type Tab, type View } from "../lib/view";
import { uses } from "../components/Shell";
import { Capital } from "./Capital";
import { Causal } from "./Causal";
import { Flows } from "./Flows";
import { Funding } from "./Funding";
import { Overview } from "./Overview";
import { Variance } from "./Variance";

/** ページごとの、固定された範囲。条件の列で変えられないものを明示する */
const FIXED: Record<Tab, string> = {
  perf: "期間は2025年3月期から2026年3月期の8四半期、年次は10年分", variance: "事業は連結だけ", capital: "計算できるのは2026年3月期の通期だけ。事業は3つとも表示", flows: "輸出元は日本だけ。事業は自動車だけ", funding: "時点は2026年3月末だけ。事業は連結", causal: "期間は2016年4月から2026年11月。事業は自動車だけ",
};
const NAME = { fy: "対象期", period: "集計期間", seg: "事業", unit: "金額の単位" } as const;

export function Bi({ s, v }: { s: Summary; v: View }) {
  const on = uses(v), off = (Object.keys(NAME) as (keyof typeof NAME)[]).filter((k) => !on.includes(k));
  if (v.data === "plan") return <NoPlan />;
  if (v.data === "demo") return <NoDemo what="ダッシュボード" />;
  return (
    <div className="sections">
      <div className="page-head"><h1>{BI_TABS.find(([k]) => k === v.tab)![1]}</h1></div>
      <nav className="subnav" aria-label="ダッシュボードのページ">{BI_TABS.map(([k, l]) => <a key={k} href={href("bi", { tab: k })} aria-current={k === v.tab ? "page" : undefined}>{l}</a>)}</nav>
      <p className="sync">{on.length > 0 && <><span className="state" data-state="ok">同期済み</span> {on.map((k) => NAME[k]).join("、")}　</>}<span className="state" data-state="wait">このページでは反映しない</span> {off.map((k) => NAME[k]).join("、")}。{FIXED[v.tab]}。</p>
      {v.tab === "perf" ? <Overview s={s} v={v} /> : v.tab === "variance" ? <Variance s={s} v={v} /> : v.tab === "capital" ? <Capital s={s} v={v} /> : v.tab === "flows" ? <Flows s={s} v={v} /> : v.tab === "funding" ? <Funding s={s} v={v} /> : <Causal s={s} />}
    </div>
  );
}
