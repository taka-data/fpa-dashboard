import type { Evidence } from "../charts/Figure";
import { type Capital, segment, segmentSources } from "./capital";
import { consolidated, HIST_DOC, type Line, lines, lineSource, periodName, prevName, type SourceRef } from "./cockpit";
import type { Summary } from "./data";
import { day, num, pct, signed } from "./format";
import type { Period, Seg, View } from "./view";
import { baseOf, DEMO, evaluate, gapOf } from "./wacc";

export const SEG_NAME: Record<Seg, string> = { all: "連結", auto: "自動車", fin: "販売金融" };
const oku = (v: number, d = 1) => `${num(v, d)}億円`, soku = (v: number, d = 1) => `${signed(v, d)}億円`;

/** 事業別の営業利益（億円）。自動車は消去を含む。手元に無い期間は null */
export function segOp(s: Summary, seg: Seg, fy: number, period: Period): number | null {
  if (seg === "all") {
    if (fy === 2026) return period === "H1" ? s.facts.fy2026_h1.operating_profit : null;
    const r = s.cockpit.consolidated.find((x) => x.fy === fy && x.period === period);
    return r ? r.op / 100 : null;
  }
  const c = period === "FY" ? segment(s.capital, SEG_NAME[seg], fy) : undefined;
  if (c) return c.op / 100;
  const get = (name: string) => s.segments.find((x) => x.axis === "事業" && x.name === name && x.metric === "operating_profit" && x.fiscal_year === fy && x.period === period)?.value;
  const parts = seg === "auto" ? [get("自動車"), get("消去")] : [get("販売金融")];
  return parts.some((x) => x === undefined) ? null : parts.reduce<number>((a, x) => a + x!, 0);
}
export const segPrev = (s: Summary, seg: Seg, fy: number, period: Period): number | null =>
  fy === 2026 ? (seg === "all" && period === "H1" ? s.facts.fy2026_h1.prior.operating_profit : null) : segOp(s, seg, fy - 1, period);

const segSales = (s: Summary, seg: Seg, fy: number, period: string): number | null => {
  if (seg === "all") { const r = s.cockpit.consolidated.find((x) => x.fy === fy && x.period === period); return r ? r.sales / 100 : null; }
  const get = (name: string) => s.segments.find((x) => x.axis === "事業" && x.name === name && x.metric === "net_sales" && x.fiscal_year === fy && x.period === period)?.value;
  const parts = seg === "auto" ? [get("自動車"), get("消去")] : [get("販売金融")];
  return parts.some((x) => x === undefined) ? null : parts.reduce<number>((a, x) => a + x!, 0);
};
export { segSales };
/** 事業別の営業利益を2期分並べる（百万円）。自動車は消去を含むため、2行の合計が連結に一致する */
export function segmentLines(s: Summary, v: Pick<View, "fy" | "period">): Line[] | null {
  const out = (["auto", "fin"] as const).map((k) => { const a = segOp(s, k, v.fy, v.period), b = segPrev(s, k, v.fy, v.period); return a === null || b === null ? null : { name: SEG_NAME[k], cur: a * 100, prev: b * 100, delta: (a - b) * 100, loc: "62〜69行「事業別」" }; });
  return out.some((x) => x === null) ? null : (out as Line[]);
}

/** judge.bad は「悪化・未達」。色だけで伝えず、必ず文字を添える */
export type Frame = { key: string; title: string; value: string; kind: Evidence | "未取得" | "独自設定"; date: string; lines: string[]; judge?: { text: string; bad: boolean }; sources: SourceRef[] };

const src = (title: string, doc: string, loc: string, period: string, kind: Evidence, extra: Partial<SourceRef> = {}): SourceRef => ({ title, doc, loc, period, unit: "億円", kind, ...extra });

function actual(s: Summary, v: View): Frame {
  const cur = segOp(s, v.seg, v.fy, v.period), prev = segPrev(s, v.seg, v.fy, v.period), name = SEG_NAME[v.seg], h1 = v.fy === 2026;
  const title = `${v.period === "FY" ? "通期" : v.period === "H1" ? "上期" : `第${v.period[1]}四半期`}実績　${name}の営業利益`;
  if (cur === null) return { key: "actual", title, value: "未取得", kind: "未取得", date: "—", lines: [h1 ? "上期の事業別の損益は、手元の資料にありません。" : "この期間の実績は、手元の資料にありません。"], sources: [] };
  const down = prev !== null && cur < prev;
  return {
    key: "actual", title, value: oku(cur), kind: "実績", date: h1 ? "2026.11.11 公表" : day(s.cockpit.basis_date),
    lines: [prev === null ? "前年の値は手元の資料にありません" : `${prevName(v.period)} ${oku(prev)}、差 ${soku(cur - prev)}`, "同じ期間の計画が未公表のため、達成率は算定不可"],
    judge: prev === null ? undefined : { text: cur < 0 ? (down ? "赤字・悪化" : "赤字・改善") : down ? "黒字・減益" : "黒字・増益", bad: cur < 0 || down },
    sources: [h1 ? src("2027年3月期 上期の連結業績", "2027年3月期 第2四半期（中間期）決算短信", "1ページ「連結業績」", "2026年4月〜9月", "実績")
      : v.seg === "all" ? src("連結営業利益", `${HIST_DOC}（${s.cockpit.docs.hist}）`, "18行「営業利益」", periodName(v.fy, v.period), "実績")
      : src(`${name}の営業利益`, `${HIST_DOC}（${s.cockpit.docs.hist}）`, "62〜69行「事業別」", periodName(v.fy, v.period), "実績", { note: v.seg === "auto" ? "自動車事業と消去の合計" : undefined })],
  };
}

function forecast(s: Summary, v: View): Frame {
  const p = s.plan, f26 = p.forecast_fy2026, name = SEG_NAME[v.seg];
  if (v.fy === 2026) {
    if (v.seg !== "all") return { key: "forecast", title: "通期着地見込", value: "未開示", kind: "未取得", date: "—", lines: [`${name}だけの会社予想は公表されていません。`], sources: [] };
    const h = s.facts.fy2026_h1, prev = segOp(s, "all", 2025, "FY")!;
    return {
      key: "forecast", title: "通期着地見込　連結営業利益", value: oku(f26.operating_profit, 0), kind: "会社予想", date: `${day(f26.confirmed)} 時点`,
      lines: [`前期実績 ${oku(prev)}、差 ${soku(f26.operating_profit - prev)}`, `年計に対する上期の進捗率 ${pct(h.operating_profit / f26.operating_profit, 1)}（達成率ではない）`],
      judge: { text: "5月の予想から据え置き", bad: false }, sources: [src("2026年度の会社見通し", f26.source, "—", "2027年3月期 通期", "会社予想")],
    };
  }
  const title = "最終予想との差　連結営業利益";
  if (v.fy !== 2025 || v.period !== "FY" || v.seg !== "all")
    return { key: "forecast", title: v.seg === "all" ? title : `最終予想との差　${name}`, value: v.fy === 2025 ? "未開示" : "未取得", kind: "未取得", date: "—",
      lines: [v.fy !== 2025 ? "この期の会社予想は、手元に集めていません。" : v.period !== "FY" ? "四半期の会社予想は公表されていません。" : "事業別の会社予想は公表されていません。"], sources: [] };
  const last = p.forecast_fy2025.revisions.at(-1)!, first = p.forecast_fy2025.revisions[0], cur = segOp(s, "all", 2025, "FY")!, diff = cur - last.operating_profit;
  return {
    key: "forecast", title, value: soku(diff), kind: "計算", date: `予想は${day(last.published)} 公表`,
    lines: [`最終予想 ${oku(last.operating_profit, 0)}、実績 ${oku(cur)}`, `${day(first.published)}の予想は${oku(first.operating_profit, 0)}`],
    judge: { text: diff >= 0 ? "予想を上回った" : "予想を下回った", bad: diff < 0 },
    sources: p.forecast_fy2025.revisions.map((r) => src(`会社予想（${day(r.published)}）`, r.source, "通期の業績見通しの表", "2026年3月期 通期", "会社予想", { url: r.url, note: r.reason })),
  };
}

export const tariffFree = (s: Summary): number => segOp(s, "auto", 2025, "FY")! - s.waterfall.fy2025.drivers.find((d) => d.name === "関税")!.value;
function target(s: Summary, v: View): Frame {
  const t = s.plan.targets, base = { key: "target", title: `中計目標　${t.name.replace(/.*「(.*)」/, "$1")}`, kind: "会社予想" as const, date: `${day(t.announced)} 公表・${t.final_year}年度` };
  if (v.seg === "fin" || v.fy < 2025) return { ...base, value: "対象外", kind: "未取得", lines: [v.seg === "fin" ? "この計画の目標は、自動車事業を対象にしています。" : "2025年5月に公表された計画で、この期は対象ではありません。"], sources: [] };
  const fcf = s.annual.find((r) => r.fiscal_year === 2025)!.fcf!;
  return {
    ...base, value: "自動車の黒字化",
    lines: [`営業利益（関税を除く） 2025年度 ${soku(tariffFree(s), 0)}　達成`, `フリーキャッシュフロー 2025年度 ${soku(fcf, 0)}（関税を含む）　未達`],
    judge: { text: "1項目が未達", bad: true },
    sources: [src("経営再建計画の目標", t.source, t.items.map((i) => `${i.label}: ${i.target}（${i.due}）`).join("\n"), "2026年度まで", "会社予想", { note: `${t.statement}\n${t.items.map((i) => `${i.label}: ${i.actual_note}`).join("\n")}` }),
      src("関税を除いた自動車事業の営業利益", "日産「2025年度決算報告」資料", "5ページ、10ページ", "2026年3月期 通期", "計算", { formula: "自動車事業の営業利益 − 米国関税の影響", note: "2024年度に追加関税は無かったため、対前年の影響額を2025年度の影響額とみなした" })],
  };
}

/** 資本効率の4項目。販売金融は株主資本だけで見る（ROE と Ke） */
export type Efficiency = { labels: [string, string, string, string]; ret: number | null; cost: number | null; spread: number | null; eva: number | null; kind: Evidence; note: string; year: string };
export function efficiency(s: Summary, v: Pick<View, "data" | "seg" | "fy" | "period">): Efficiency {
  if (v.data === "demo") { const r = evaluate(DEMO); return { labels: ["ROIC", "WACC", "差", "経済利益"], ret: r.roic, cost: r.wacc, spread: r.spread, eva: r.eva, kind: "試算", note: "架空の値", year: "架空の期間" }; }
  const c: Capital = s.capital, full = v.period === "FY" && v.fy <= 2025, r = full ? segment(c, SEG_NAME[v.seg], v.fy) : undefined, year = periodName(v.fy, v.period);
  if (v.seg === "fin") {
    const ke = r?.wacc ? c.finance_wacc.ke : null, roe = r?.roe ?? null, gap = roe !== null && ke !== null ? roe - ke : null;
    return { labels: ["ROE", "株主資本コスト（Ke）", "差（ROE − Ke）", "株主に対する経済利益"], ret: roe, cost: ke, spread: gap === null ? null : gap * 1e4, eva: gap === null ? null : gap * r!.equity_avg!, kind: "試算", note: "金融事業は借入が事業の仕入れにあたるため、株主資本だけで比べます", year };
  }
  return { labels: ["ROIC", "WACC", "差（ROIC − WACC）", "経済利益"], ret: r?.roic ?? null, cost: r?.wacc ?? null, spread: r?.spread == null ? null : r.spread * 1e4, eva: r?.eva ?? null, kind: "試算", note: v.seg === "auto" ? "自動車は消去を含みます" : "連結のWACCは、自動車と販売金融の加重平均です", year };
}
export const bp = (v: number, digits = 0): string => `${signed(v, digits)}bp`;

function shortage(s: Summary, v: View, goal: number): Frame {
  const own = efficiency(s, v), old = own.spread === null && v.data === "public", e = old ? efficiency(s, { ...v, fy: 2025, period: "FY" }) : own, left = e.spread === null ? null : Math.max(0, goal - e.spread);
  return {
    key: "shortage", title: "目標スプレッドまでの不足", value: left === null ? "未算定" : `${num(left)}bp`, kind: "独自設定", date: e.year,
    lines: [`目標 ${bp(goal)}（独自設定）、いまの差 ${e.spread === null ? "未算定" : bp(e.spread)}`, old ? `選んだ期間は未算定のため、${e.year}の値です` : v.seg === "fin" ? "ROEとKeの差で計算" : "ROICとWACCの差で計算"],
    judge: left === null ? undefined : { text: left > 0 ? "未達" : "達成", bad: left > 0 }, sources: v.data === "demo" ? [] : segmentSources(s.capital),
  };
}

export function frames(s: Summary, v: View, goal: number): Frame[] {
  if (v.data === "demo") {
    const e = evaluate(DEMO), none = (key: string, title: string): Frame => ({ key, title, value: "なし", kind: "未取得", date: "—", lines: ["架空デモには、この項目の値を用意していません。"], sources: [] });
    return [none("actual", "通期実績　営業利益"), none("forecast", "通期着地見込"), none("target", "中計目標"),
      { key: "shortage", title: "目標スプレッドまでの不足", value: `${num(gapOf(DEMO, { kind: "spread", value: goal }))}bp`, kind: "独自設定", date: "架空の期間", lines: [`目標 ${bp(goal)}、いまの差 ${bp(e.spread)}`, "仕様書の計算例"], judge: { text: e.spread < goal ? "未達" : "達成", bad: e.spread < goal }, sources: [] }];
  }
  return [actual(s, v), forecast(s, v), target(s, v), shortage(s, v, goal)];
}
export const goalOf = (v: Pick<View, "data" | "goal" | "target">): number => (v.goal === "spread" && v.target !== null ? v.target : v.data === "demo" ? 120 : 0);

/** 連結の利益率を何ポイント動かしたか。全地域と消去を足すと、連結の利益率の変化に一致する */
export function contribution(s: Summary, v: Pick<View, "fy" | "period">, r: Line): number | null {
  const at = (fy: number) => s.cockpit.consolidated.find((x) => x.fy === fy && x.period === v.period), a = at(v.fy), b = at(v.fy - 1);
  return a && b ? r.cur / a.sales - r.prev / b.sales : null;
}
export const conMargin = (s: Summary, v: Pick<View, "fy" | "period">) => { const c = consolidated(s.cockpit, v.fy, v.period); return c ? contribution(s, v, c) : null; };

/** 会議で確認する事項の例。会社の実際の指示ではない */
export type Priority = { id: string; matter: string; impact: string; impactNote: string; kind: Evidence; owner: string; state: "見積待ち" | "未開示" | "感度分析のみ"; ask: Partial<View>; why: string; request: string };
export function priorities(s: Summary): Priority[] {
  const all = lines(s.cockpit, { basis: "location", fy: 2025, period: "FY" })!, jp = all.find((r) => r.name === "日本")!, eu = all.find((r) => r.name === "欧州")!;
  const b = baseOf(s, { data: "public", seg: "auto" }), drop = b.w * (1 - b.t) * 50, due = s.funding.liquidity.auto_maturity_fy2026;
  return [
    { id: "refi", matter: "財務に、同条件の借換見積を依頼する", impact: `WACC −${num(drop, 1)}bp`, impactNote: `新しい借入の金利が50bp下がった場合の感度。2026年度に返済を迎える自動車事業の債務は約${num(due)}億円`, kind: "試算", owner: "財務部", state: "見積待ち", ask: { ask: "refi" },
      why: "金利の低下幅を裏付ける見積がなく、いまは感度しか計算できない。", request: "同じ通貨・年限・返済順位・担保で、銀行借入と社債の見積を取得する" },
    { id: "japan", matter: `日本の減益${num(-jp.delta / 100, 2)}億円の要因を特定する`, impact: `${num(jp.delta / 100, 2)}億円`, impactNote: "所在地別の営業利益の前期差", kind: "計算", owner: "日本事業、経理", state: "未開示", ask: { ask: "breakdown", region: "日本" },
      why: "所在地別の増減要因は開示されていない。", request: "日本の減益を、台数・構成、価格、原価、関税負担、移転価格に分けた内訳を作る" },
    { id: "europe", matter: `欧州の営業赤字${num(-eu.cur / 100, 2)}億円の内訳を確認する`, impact: `${num(eu.cur / 100, 2)}億円`, impactNote: "所在地別の営業利益", kind: "実績", owner: "欧州事業、経理", state: "未開示", ask: { ask: "breakeven", region: "欧州" },
      why: "費目別の原価と固定費は開示されていない。", request: "欧州の営業費用を、原価、販売奨励金、物流費、回避できる固定費に分けた内訳を作る" },
  ];
}
export const prioritySource = (s: Summary): SourceRef => lineSource(s.cockpit, { fy: 2025, period: "FY", basis: "location" } as View, lines(s.cockpit, { basis: "location", fy: 2025, period: "FY" })!.filter((r) => r.name === "日本" || r.name === "欧州"));
