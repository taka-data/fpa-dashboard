import { type ReactNode, useEffect, useRef } from "react";
import { DataTable, EvidenceTag } from "../charts/Figure";
import { fromRegion, fromScenario, goalName, scenarioName } from "../lib/agenda";
import { waccSource } from "../lib/capital";
import type { Summary } from "../lib/data";
import { num, signed } from "../lib/format";
import { type Goal, setView, type Sim, type View } from "../lib/view";
import { atLeverage, type Base, baseOf, evaluate, gapOf, type Inputs, inputsOf, need, relever, type Scenario, scenarios, waccOf } from "../lib/wacc";
import { Improve } from "../pages/Improve";
import { Plan } from "../pages/Plan";
import { useActions } from "./Actions";
import { useSource } from "./Source";

const TABS: [Exclude<Sim, "">, string][] = [["wacc", "資本コストとスプレッド"], ["cost", "地域の費用削減"], ["plan", "会社予想の達成率"]];
const pc = (x: number, d = 2) => `${num(x * 100, d)}%`, ok = (mil: number, d = 0) => `${num(mil / 100, d)}億円`;

/** 数値の入力。空にすると初期値に戻る */
function Field({ label, unit, value, onChange, min = 0, step = 1 }: { label: string; unit: string; value: number; onChange: (v: number | null) => void; min?: number; step?: number }) {
  return <label className="field"><span>{label}</span><span className="field-in"><input type="number" inputMode="decimal" min={min} step={step} value={Number(value.toFixed(2))} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />{unit}</span></label>;
}

const GOALS: [Goal, string, string][] = [["wacc", "WACCの低下幅", "bp"], ["spread", "ROIC − WACC", "bp"], ["eva", "経済利益", "億円"]];
function verdict(r: Scenario, i: Inputs, b: Base): string {
  if (r.after.kd < b.floor - 1e-9) return `制約違反。Kdが${b.floorNote}を下回る`;
  if (r.left === 0) return r.key === "now" ? "すでに達成" : r.key === "B" ? "達成。Keが下がる根拠の確認が必要" : r.key === "C" ? "達成。利益の改善案と追加投資の確認が必要" : "達成";
  return `あと${num(r.left)}bp不足${r.key === "A" ? "。見積を確認" : r.key === "C" && i.goal.kind === "wacc" ? "。利益が増えてもWACCは下がらない" : ""}`;
}

function Leverage({ s, b, seg }: { s: Summary; b: Base; seg: View["seg"] }) {
  const c = s.capital, k = c.auto_cases[0], fin = seg === "fin";
  if (b.demo || fin) return null;
  const m = { rf: k.rf, erp: k.erp, betaU: c.inputs.beta.auto.unlevered }, list = [b.w, 0.6, 0.5, 0.4, 0.3], base = waccOf(b);
  return (
    <section>
      <h3>資本構成を変えた場合 <EvidenceTag kind="試算" /></h3>
      <DataTable columns={["負債の割合", "β", "Ke", "WACC", "現状との差"]} rows={list.map((w, n) => { const x = n === 0 ? b : atLeverage(b, m, w), wacc = waccOf(x); return [n === 0 ? `${pc(w, 1)}（現状）` : pc(w, 0), num(relever(m.betaU, w, b.t), 2), pc(x.ke), pc(wacc), n === 0 ? "—" : `${signed((wacc - base) * 1e4)}bp`]; })} />
      <p className="small">負債を減らすとKeは下がりますが、利息の税効果も減ります。Kdは{pc(b.kd)}のままと置いています。借入見積、格付け、最低限の手元資金を満たすかは確認していません。</p>
    </section>
  );
}

type Row = { name: string; who: string; change: string; backed: string; wacc: number | null; spread: number | null; cash: string; limit: string; next: string; state: "見積待ち" | "感度分析のみ" | "制約違反" };
function actions(s: Summary, b: Base, i: Inputs): Row[] {
  const d = b.w * (1 - b.t), kd = i.kd * d, ke = i.ke * (1 - b.w), low = b.kd - i.kd / 1e4 < b.floor, due = s.funding.liquidity.auto_maturity_fy2026, auto = !b.demo && b.name.startsWith("自動車");
  const none = "見積なし";
  return [
    { name: "借換条件の競争", who: "銀行、社債の引受会社", change: `新規の借入金利 −${num(i.kd)}bp`, backed: none, wacc: kd, spread: kd, cash: auto ? `利払い 年約−${num((due * i.kd) / 1e4, 1)}億円（2026年度の償還${num(due)}億円が対象）` : "対象残高の確認が必要", limit: low ? `${b.floorNote}${pc(b.floor)}を下回る` : `${b.floorNote}${pc(b.floor)}`, next: "同じ通貨・年限・順位・担保で見積を取る", state: low ? "制約違反" : "見積待ち" },
    { name: "信用スプレッドの縮小", who: "貸し手、格付会社", change: "在庫圧縮や資産売却の後の返済案", backed: none, wacc: null, spread: null, cash: "未算定", limit: auto ? "自動車事業は営業赤字のため、利益に対する負債の倍率では比べない" : "最低限の手元資金", next: "資金繰りの下振れを作り、貸し手の条件表と照合する", state: "感度分析のみ" },
    { name: "資本構成の見直し", who: "取締役会、株主", change: "負債の割合を変える", backed: none, wacc: null, spread: null, cash: "返済か増資が必要", limit: "手元資金と格付けの下限が未設定", next: "負債の割合ごとに、借入見積と格付けを確認する", state: "感度分析のみ" },
    { name: "事業リスクの変更", who: "取引先、事業部", change: `Ke −${num(i.ke)}bp`, backed: "根拠なし", wacc: ke, spread: ke, cash: "未算定", limit: "保険や為替予約だけでは、βの低下とみなさない", next: "長期契約や価格転嫁の条項で、市場との連動が変わる証拠を集める", state: "感度分析のみ" },
    { name: "調達通貨と国別リスク", who: "財務、海外子会社", change: "通貨ごとの差し引き残高を集計する", backed: none, wacc: null, spread: null, cash: "未算定", limit: "名目金利の低さだけで選ばない", next: "為替ヘッジ後の金利を、同じ通貨に直して比べる", state: "感度分析のみ" },
    { name: "利益の改善", who: "事業企画、各事業部", change: `税引後の利益 +${ok(i.nopat)}`, backed: "改善案なし", wacc: 0, spread: (i.nopat / b.capital) * 1e4, cash: "追加投資が必要なら別に見込む", limit: "追加投資なしと仮定", next: "投資を含めた改善案を精査する", state: "感度分析のみ" },
  ];
}

function WaccPanel({ s, v }: { s: Summary; v: View }) {
  const open = useSource(), { add } = useActions(), b = baseOf(s, v), i = inputsOf(b, v), list = scenarios(b, i), gap = gapOf(b, i.goal), n = need(b, gap), goal = GOALS.find(([k]) => k === i.goal.kind)!, now = evaluate(b), q = s.funding.liquidity, erp = b.demo ? 0.05 : v.seg === "fin" ? null : s.capital.auto_cases[0].erp;
  const cell = (r: Scenario) => [pc(r.result.roic), pc(r.result.wacc), `${signed(r.result.spread)}bp`, ok(r.result.eva)];
  return (
    <>
      <p className="lead-line" aria-live="polite">{gap === 0 ? <>目標「{goalName(i)}」は、いまの値で達成しています。</> : <>{b.name}は、目標まで<strong>{num(gap)}bp</strong>足りません。{n.kd === null ? "負債が無いため、金利では動きません。" : n.belowFloor ? `金利だけで埋めるには${num(n.kd)}bpの低下が必要で、実現できる水準を下回ります。` : `金利だけなら${num(n.kd)}bpの低下が必要です。`}</>}</p>
      <div className="wacc-top">
        <section>
          <h3>1. 目標を選ぶ</h3>
          <div className="segmented" role="group" aria-label="目標の種類">{GOALS.map(([k, l]) => <button key={k} type="button" aria-pressed={k === i.goal.kind} onClick={() => setView({ goal: k, target: null, nopat: null })}>{l}</button>)}</div>
          <Field label={i.goal.kind === "wacc" ? "下げたい幅" : "目標（独自設定）"} unit={goal[2]} min={i.goal.kind === "wacc" ? 0 : -100000} value={i.goal.kind === "eva" ? i.goal.value / 100 : i.goal.value} onChange={(x) => setView({ target: x, nopat: null })} />
        </section>
        <section>
          <h3>2. 固定する前提</h3>
          <dl className="known">
            <div><dt>対象</dt><dd>{b.name}、{b.basis}、円</dd></div>
            <div><dt>負債の割合</dt><dd>{pc(b.w, 1)}（{b.demo ? "例" : "時価ベース"}）</dd></div>
            <div><dt>税効果</dt><dd>{pc(b.t, 1)}</dd></div>
            <div><dt>金利の下限</dt><dd>{pc(b.floor)}（{b.floorNote}）</dd></div>
            <div><dt>許容格付け</dt><dd>未設定{!b.demo && <>（いまは{Object.entries(s.funding.ratings.values).map(([k, x]) => `${k} ${x}`).join("、")}）</>}</dd></div>
            <div><dt>最低流動性</dt><dd>未設定{!b.demo && <>（自動車事業の手元資金は{num(q.auto_cash)}億円）</>}</dd></div>
          </dl>
          {v.seg === "all" && !b.demo && <p className="small">連結は事業ごとに資本構成が違うため、自動車事業で計算しています。</p>}
        </section>
        <section>
          <h3>3. 変化を入れる</h3>
          <Field label="Kdの低下" unit="bp" value={i.kd} onChange={(x) => setView({ kd: x })} />
          <Field label="Keの低下" unit="bp" value={i.ke} onChange={(x) => setView({ ke: x })} />
          <Field label="NOPATの増加" unit="億円" value={i.nopat / 100} onChange={(x) => setView({ nopat: x })} />
          <Field label="下振れ時の実現率" unit="%" value={i.real * 100} onChange={(x) => setView({ real: x ?? 50 })} />
        </section>
      </div>
      <section>
        <h3>現状、単独、組合せ、下振れの比較 <EvidenceTag kind="試算" /></h3>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="比較案"><table className="scenario stack"><thead><tr><th scope="col">比較案</th><th scope="col" className="num">ROIC</th><th scope="col" className="num">WACC</th><th scope="col" className="num">差</th><th scope="col" className="num">経済利益</th><th scope="col">次の判断</th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.key} data-ok={r.left === 0}><th scope="row">{r.key === "now" ? "現状" : <><b>{r.name}</b> {scenarioName(r, i)}</>}</th>{cell(r).map((x, k) => <td key={k} className="num" data-label={["ROIC", "WACC", "差", "経済利益"][k]}>{x}</td>)}<td data-label="次の判断">{verdict(r, i, b)}</td></tr>)}</tbody></table></div>
        <p className="small">経済利益の増加には、利払いの減少がすでに入っています。別に足すと二重になります。{erp !== null && i.ke > 0 && <>Keの{num(i.ke)}bp低下は、株式リスクプレミアム{pc(erp, 1)}のもとでβが{num(i.ke / 1e4 / erp, 2)}下がることに相当します。</>}</p>
      </section>
      {gap > 0 && <section>
        <h3>他の条件を固定したとき、単独で必要な変化</h3>
        <DataTable columns={["動かす条件", "いま", "必要な変化", "変化後", "判定"]} rows={[
          ["借入金利（Kd）", pc(b.kd), n.kd === null ? "効かない" : `−${num(n.kd, 2)}bp`, n.kdAfter === null ? "—" : pc(n.kdAfter, 3), n.kd === null ? "負債なし" : n.belowFloor ? "制約違反" : "見積待ち"],
          ["株主資本コスト（Ke）", pc(b.ke), n.ke === null ? "効かない" : `−${num(n.ke, 2)}bp`, n.keAfter === null ? "—" : pc(n.keAfter), n.keAfter !== null && n.keAfter < 0 ? "制約違反" : "根拠待ち"],
          ["税引後の利益（NOPAT）", ok(b.nopat), i.goal.kind === "wacc" ? "効かない" : `+${ok(n.nopat)}`, i.goal.kind === "wacc" ? "—" : ok(b.nopat + n.nopat), i.goal.kind === "wacc" ? "WACCは下がらない" : "改善案待ち"]]} />
      </section>}
      <section>
        <h3>施策を、だれに何を頼むかに置き換える</h3>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="施策の一覧"><table className="stack measures"><thead><tr>{["施策", "働きかける相手", "必要な変化", "見積で裏付けられた範囲", "WACC低下", "スプレッド改善", "資金の出入り", "制約", "次の確認"].map((h, k) => <th key={h} scope="col" className={k === 4 || k === 5 ? "num" : ""}>{h}</th>)}</tr></thead>
          <tbody>{actions(s, b, i).map((r) => <tr key={r.name}><th scope="row">{r.name}<span className="state" data-state={r.state === "制約違反" ? "bad" : "wait"}>{r.state}</span></th><td data-label="相手">{r.who}</td><td data-label="必要な変化">{r.change}</td><td data-label="見積の裏付け">{r.backed}</td><td data-label="WACC低下" className="num">{r.wacc === null ? "未算定" : `${num(r.wacc, 1)}bp`}</td><td data-label="スプレッド改善" className="num">{r.spread === null ? "未算定" : `${num(r.spread, 1)}bp`}</td><td data-label="資金の出入り">{r.cash}</td><td data-label="制約">{r.limit}</td><td data-label="次の確認">{r.next}</td></tr>)}</tbody></table></div>
        <p className="small">「実行条件確認済み」の施策はありません。見積がそろうまで、どの案も推奨しません。</p>
      </section>
      <Leverage s={s} b={b} seg={v.seg} />
      <div className="actions"><button type="button" className="primary" onClick={() => { setView({ sim: "" }); add(fromScenario(s, b, i, list)); }}>調査承認案を作る</button>
        {!b.demo && <button type="button" className="go" onClick={() => open([waccSource(s.capital)])}>計算式と出典 <span aria-hidden="true">↗</span></button>}
        <span className="small">現状: ROIC {pc(now.roic)}、WACC {pc(now.wacc)}</span></div>
    </>
  );
}

/** コックピットと Genie の両方から開く、施策の比較。条件は URL に持つ */
export function Measures({ s, v }: { s: Summary; v: View }) {
  const ref = useRef<HTMLDialogElement>(null), { add } = useActions(), shown = v.sim !== "";
  useEffect(() => { const d = ref.current!; if (shown && !d.open) { d.showModal(); d.scrollTop = 0; } else if (!shown && d.open) d.close(); }, [shown]);
  const close = () => setView({ sim: "" }), demo = v.data === "demo";
  const body: Record<Exclude<Sim, "">, () => ReactNode> = {
    wacc: () => <WaccPanel s={s} v={v} />,
    cost: () => <Improve s={s} v={v} onAdd={() => { close(); add(fromRegion(s, { region: v.region, fy: v.fy, period: v.period, rate: v.rate })); }} />,
    plan: () => <Plan s={s} />,
  };
  return (
    <dialog ref={ref} className="measures-panel" aria-labelledby="measures-title" onClose={() => { if (shown) close(); }} onClick={(e) => { if (e.target === ref.current) close(); }}>
      {v.sim !== "" && <div className="panel-body">
        <div className="panel-head"><h2 id="measures-title">施策の比較{demo && "（架空デモ）"}</h2>
          {!demo && <div className="segmented" role="group" aria-label="比較の種類">{TABS.map(([k, l]) => <button key={k} type="button" aria-pressed={k === v.sim} onClick={() => setView({ sim: k })}>{l}</button>)}</div>}
          <button type="button" className="outline" onClick={close}>閉じる</button></div>
        {demo ? body.wacc() : body[v.sim]()}
      </div>}
    </dialog>
  );
}
