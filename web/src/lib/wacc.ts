import { segment } from "./capital";
import type { Summary } from "./data";
import type { Goal, View } from "./view";

/**
 * 資本コストの計算（仕様 第3章）。金額は百万円、率は小数、差と変化幅は bp（1bp = 0.01ポイント）で持つ。
 *   WACC = (1 − w) × Ke + w × (1 − t) × Kd、w = 負債 ÷（負債 + 株主資本）
 *   経済利益 = NOPAT − 平均投下資本 × WACC。利払いの節約額は足さない（WACC に入っているため二重になる）
 */
export const FORMULA_VERSION = "wacc-1";
export type Base = { name: string; capital: number; nopat: number; w: number; t: number; ke: number; kd: number; floor: number; floorNote: string; basis: string; demo: boolean };
/** kd と ke は下げ幅（bp）、nopat は増加額（百万円） */
export type Change = { kd?: number; ke?: number; nopat?: number };
export type Result = { roic: number; wacc: number; spread: number; eva: number };
const EPS = 1e-6;

export const roicOf = (b: Pick<Base, "nopat" | "capital">): number => b.nopat / b.capital;
export const waccOf = (b: Pick<Base, "w" | "t" | "ke" | "kd">): number => (1 - b.w) * b.ke + b.w * (1 - b.t) * b.kd;
export function evaluate(b: Base): Result {
  const roic = roicOf(b), wacc = waccOf(b);
  return { roic, wacc, spread: (roic - wacc) * 1e4, eva: b.nopat - b.capital * wacc };
}
export const apply = (b: Base, c: Change): Base => ({ ...b, kd: b.kd - (c.kd ?? 0) / 1e4, ke: b.ke - (c.ke ?? 0) / 1e4, nopat: b.nopat + (c.nopat ?? 0) });

export type Target = { kind: Goal; value: number };
/** 目標までの不足（bp）。WACC低下幅の目標では、下げたい幅そのもの。達成済みなら 0 */
export function gapOf(b: Base, g: Target): number {
  const r = evaluate(b);
  if (g.kind === "wacc") return Math.max(0, g.value);
  if (g.kind === "eva") return Math.max(0, ((g.value - r.eva) / b.capital) * 1e4);
  return Math.max(0, g.value - r.spread);
}
/** 施策のあとに残る不足（bp）。WACC低下幅の目標では、利益を増やしても達成したことにならない */
export const remaining = (b: Base, after: Base, g: Target): number => {
  const left = g.kind === "wacc" ? g.value - (waccOf(b) - waccOf(after)) * 1e4 : gapOf(after, g);
  return left > EPS ? left : 0;
};

export type Need = { kd: number | null; kdAfter: number | null; belowFloor: boolean; ke: number | null; keAfter: number | null; nopat: number };
/** 他の条件を固定したとき、それぞれ単独で必要な変化。負債が無ければ Kd は効かない（null） */
export function need(b: Base, gap: number): Need {
  const d = b.w * (1 - b.t), e = 1 - b.w, kd = d > 0 ? gap / d : null, ke = e > 0 ? gap / e : null;
  const kdAfter = kd === null ? null : b.kd - kd / 1e4;
  return { kd, kdAfter, belowFloor: kdAfter !== null && gap > 0 && kdAfter < b.floor - EPS, ke, keAfter: ke === null ? null : b.ke - ke / 1e4, nopat: (gap / 1e4) * b.capital };
}

/** 負債のβをゼロとみなす簡易式。D/E = w ÷ (1 − w) */
export const relever = (betaU: number, w: number, t: number): number => betaU * (1 + (1 - t) * (w / (1 - w)));
export const unlever = (betaL: number, w: number, t: number): number => betaL / (1 + (1 - t) * (w / (1 - w)));
/** 負債比率を変えたときの Ke と WACC。Kd は変わらないと置く（実際は負債が増えれば上がる） */
export function atLeverage(b: Base, m: { rf: number; erp: number; betaU: number }, w: number): Base {
  return { ...b, w, ke: m.rf + relever(m.betaU, w, b.t) * m.erp };
}

/** 仕様 3.3 の架空例。日産の実績や目標ではない */
export const DEMO: Base = { name: "モデル企業", capital: 1_000_000, nopat: 80_000, w: 0.4, t: 0.3, ke: 0.1, kd: 0.04, floor: 0.03, floorNote: "例として置いた下限", basis: "架空の値", demo: true };

/** いまの条件で使う計算の土台。連結は事業ごとに資本構成が違うため、自動車で計算する */
export function baseOf(s: Summary, v: Pick<View, "data" | "seg">): Base {
  if (v.data === "demo") return DEMO;
  const c = s.capital, fin = v.seg === "fin", r = segment(c, fin ? "販売金融" : "自動車")!, k = fin ? { ...c.finance_wacc } : c.auto_cases[0];
  return { name: fin ? "販売金融事業" : "自動車事業", capital: r.capital, nopat: r.nopat, w: 1 - k.equity, t: k.tax, ke: k.ke, kd: k.kd, floor: c.inputs.bonds.日本[0] / 100, floorNote: "日本の10年国債の利回り", basis: "2026年3月期 通期、市場の値は2026年3月末", demo: false };
}

export type Inputs = { goal: Target; kd: number; ke: number; nopat: number; real: number };
/** 入力の初期値。架空デモは仕様の例、公開実績は「差をゼロにする」目標から始める */
export function inputsOf(b: Base, v: Pick<View, "goal" | "target" | "kd" | "ke" | "nopat" | "real">): Inputs {
  const start = { wacc: b.demo ? 32 : 50, spread: b.demo ? 120 : 0, eva: b.demo ? 12_000 : 0 }[v.goal];
  const goal: Target = { kind: v.goal, value: v.target === null ? start : v.goal === "eva" ? v.target * 100 : v.target };
  const kd = v.kd ?? 50, ke = v.ke ?? 30, left = remaining(b, apply(b, { kd }), goal.kind === "wacc" ? { kind: "spread", value: b.demo ? 120 : 0 } : goal);
  return { goal, kd, ke, nopat: v.nopat === null ? Math.ceil(((left / 1e4) * b.capital) / 100 - EPS) * 100 : v.nopat * 100, real: v.real / 100 };
}

export type Scenario = { key: string; name: string; change: Change; after: Base; result: Result; left: number };
/** 現状 → 単独 → 組合せ → 下振れ */
export function scenarios(b: Base, i: Inputs): Scenario[] {
  const row = (key: string, name: string, c: Change): Scenario => { const after = apply(b, c); return { key, name, change: c, after, result: evaluate(after), left: remaining(b, after, i.goal) }; };
  const cut = (c: Change): Change => ({ kd: (c.kd ?? 0) * i.real, ke: (c.ke ?? 0) * i.real, nopat: (c.nopat ?? 0) * i.real });
  const B = { kd: i.kd, ke: i.ke }, C = { kd: i.kd, nopat: i.nopat };
  return [row("now", "現状", {}), row("A", "A", { kd: i.kd }), row("B", "B", B), row("C", "C", C), row("B-", "Bの下振れ", cut(B)), row("C-", "Cの下振れ", cut(C))];
}
