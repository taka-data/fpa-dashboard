import { useState } from "react";
import { type Step, WaterfallChart } from "../charts/Bars";
import { DataTable, Figure } from "../charts/Figure";
import { Missing } from "../components/Actions";
import { periodName, prevName, waterfallFor } from "../lib/cockpit";
import type { Fin, Summary, Waterfall } from "../lib/data";
import { num, signed } from "../lib/format";
import type { View } from "../lib/view";

const LEGEND = [{ label: "増益", color: "var(--pos)" }, { label: "減益", color: "var(--neg)" }, { label: "営業利益", color: "var(--ink-bar)" }];
const IR = "日産「主要財務値推移」（2025年度通期）";

/** 損益計算書の科目で分けた増減（億円）。要因ごとの和は営業利益の差に一致する */
export function accounting(s: Summary, fy: number, period: string): { prev: number; cur: number; steps: Step[]; gross: number } | null {
  const rows: Fin[] = period === "FY" ? s.annual : s.quarterly, at = (y: number) => rows.find((r) => r.fiscal_year === y && (period === "FY" || r.period === period)), a = at(fy), b = at(fy - 1);
  if (!a || !b || [a, b].some((r) => r.cogs == null || r.sga == null)) return null;
  const d = (k: string) => a[k]! - b[k]!;
  return { prev: b.operating_profit!, cur: a.operating_profit!, steps: [{ name: "売上高", value: d("net_sales") }, { name: "売上原価", value: -d("cogs") }, { name: "販管費", value: -d("sga") }], gross: d("gross_profit") };
}

function Company({ w, plan }: { w: Waterfall; plan: boolean }) {
  return (
    <>
      <Figure title={`営業利益の増減 ${w.title}・億円`} evidence={plan ? "会社予想" : "会社説明"} source={w.source} legend={LEGEND}
        table={{ columns: ["要因", "影響額（億円）"], rows: [[w.start.label, num(w.start.value)], ...w.drivers.map((d) => [d.name, signed(d.value)]), [w.end.label, num(w.end.value)]] }}>
        <WaterfallChart start={w.start} steps={w.drivers} endLabel={w.end.label} unit="億円" ariaLabel={`${w.title}の営業利益増減`} /></Figure>
      <h3>要因の内訳</h3>
      <div className="breakdown">{w.drivers.filter((d) => d.children.length > 0).map((d) => <div key={d.name}><h4>{d.name} <span>{signed(d.value)}</span></h4><ul>{d.children.map((c) => <li key={c.name}><span>{c.name}</span><span className="n">{signed(c.value)}</span></li>)}</ul></div>)}</div>
      <p className="small">単位は億円。内訳の合計は、四捨五入のため1億円ずれることがあります。会社が示した要因の足し引きで、「その要因が無ければどうなっていたか」を示すものではありません。</p>
    </>
  );
}

export function Variance({ s, v }: { s: Summary; v: View }) {
  const [mode, setMode] = useState<"accounting" | "company" | "plan">("company"), acc = accounting(s, v.fy, v.period), w = waterfallFor(s, v), sp = s.sales_performance, us = sp.volume.find((r) => r.region === "米国")!, usP = sp.price.find((r) => r.region === "米国")!, name = periodName(v.fy, v.period);
  return (
    <>
      <section className="card">
        <div className="row-between"><h2>連結営業利益の増減</h2><div className="segmented" role="group" aria-label="分け方">{([["accounting", "会計の科目で分ける"], ["company", "会社の説明"], ["plan", "2026年度の会社予想"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={k === mode} onClick={() => setMode(k)}>{l}</button>)}</div></div>
        <p className="small">2つの分け方は、同じ増減を別の切り口で見たものです。合算すると二重になります。</p>
        {mode === "plan" ? <Company w={s.waterfall.fy2026plan} plan /> : mode === "company" ? (w ? <Company w={w} plan={false} /> : <Missing what={`${name}の会社による増減要因`} />)
          : acc ? <Figure title={`営業利益の増減 ${name}（${prevName(v.period)}比）・億円`} evidence="計算" source={IR} legend={LEGEND} note={`粗利の増減は${signed(acc.gross, 1)}億円です。売上原価と販管費は、減ると増益として表示しています。`}
            table={{ columns: ["科目", "影響額（億円）"], rows: [[prevName(v.period), num(acc.prev, 1)], ...acc.steps.map((x) => [x.name, signed(x.value, 1)]), ["当期", num(acc.cur, 1)]] }}>
            <WaterfallChart start={{ label: prevName(v.period), value: acc.prev }} steps={acc.steps} endLabel="当期" unit="億円" ariaLabel="会計の科目で分けた営業利益の増減" /></Figure> : <Missing what={`${name}の科目別の前期比`} />}
      </section>
      <section className="card">
        <h2>米国: 台数と価格の悪化を、車種構成と販売奨励金の総額で補った</h2>
        <p>2026年3月期の米国は、台数減で{num(us.volume)}億円、1台あたり奨励金の増加などで{num(usP.incentive_price)}億円のマイナスでした。一方で、利益率の高い車種への移行が{signed(us.mix)}億円、台数減に伴う奨励金の減少が{signed(us.incentive_volume)}億円のプラスです。</p>
        <h3>地域別の販売パフォーマンス（2026年3月期 通期、億円、前期比）</h3>
        <DataTable columns={["地域", "台数", "構成", "奨励金（台数・構成）", "奨励金・価格改定（単価）", "その他", "合計"]} rows={sp.volume.map((r, i) => { const p = sp.price[i]; return [r.region, signed(r.volume), signed(r.mix), signed(r.incentive_volume), signed(p.incentive_price), signed(p.other), signed(r.total + p.total)]; })} />
        <p className="small">出典: {sp.source}</p>
      </section>
    </>
  );
}
