import type { Capital } from "./capital";
import type { Cockpit } from "./cockpit";

export type Child = { name: string; value: number };
export type Driver = { name: string; value: number; kind: string; children: Child[] };
export type Waterfall = {
  title: string; unit: string; source: string;
  start: { label: string; value: number }; end: { label: string; value: number }; drivers: Driver[];
};
export type WaterfallKey = "fy2025" | "fy2025q4" | "fy2026plan";
export type Fin = { fiscal_year: number; period?: string } & Record<string, number | null>;
export type Segment = { axis: string; name: string; metric: string; fiscal_year: number; period: string; value: number };
export type Check = {
  category: string; check_name: string; n: number; failures: number; status: "ok" | "issuer_error"; detail: string; note: string;
};
export type DesignKey = "exports_na" | "sales_us";
export type WindowKey = "anticipation" | "tariff25" | "tariff15";
export type Effect = {
  design: DesignKey; spec: string; window: WindowKey; effect: number; ci_low: number; ci_high: number;
  p_value: number; n_placebo: number; p_value_ex_covid: number | null; n_placebo_ex_covid: number;
};
export type PathRow = { design: DesignKey; month: string; effect: number; counterfactual: number; actual: number };
type VolumeRow = { region: string; volume: number; mix: number; incentive_volume: number; total: number };
type PriceRow = { region: string; incentive_price: number; other: number; total: number };
export type Revision = { published: string; label: string; net_sales: number; operating_profit: number; net_income: number; retail_k_units: number | null; reason: string; source: string; url: string };
export type PlanTarget = { key: string; label: string; target: string; target_value: number; actual?: number; unit: string; due: string; actual_note: string };
export type PlanData = {
  forecast_fy2025: { note: string; revisions: Revision[] };
  forecast_fy2026: { published: string; confirmed: string; net_sales: number; operating_profit: number; net_income: number; usdjpy: number; eurjpy: number; retail_k_units: number; production_k_units: number; capex: number; depreciation: number; rnd: number; source: string };
  targets: { name: string; announced: string; final_year: number; source: string; statement: string; items: PlanTarget[] };
};
export type Bond = { issuer: string; name: string; issued: string; currency: string; opening: number; closing: number; within_1y: number; foreign_thousand: number | null; rate_low: number; rate_high: number; collateral: string; maturity: string };
export type Borrowing = { name: string; opening: number; closing: number; rate: number; maturity: string };
export type Funding = {
  as_of: string; source: string;
  bonds: { source: string; rows: Bond[]; total: { opening: number; closing: number; within_1y: number } };
  borrowings: { source: string; note: string; rows: Borrowing[]; total: { opening: number; closing: number } };
  maturity: { source: string; buckets: string[]; rows: Record<string, number[]>; total: number[] };
  liquidity: { source: string; auto_cash: number; auto_net_cash: number; auto_net_cash_prior: number; committed_unused: number; auto_committed_unused: number; auto_debt: number; finance_debt: number; auto_maturity_fy2026: number; raised_fy2025: number; note: string };
  ratings: { as_of: string; source: string; values: Record<string, string> };
};
export type Measure = "sales" | "production" | "exports";
/** latest は最も新しい資料の値、first は最初に公表された値。vintage は採用した資料の番号 */
export type MonthlyRow = { measure: Measure; region: string; latest: number[]; first: number[]; vintage: number[] };
export type Monthly = { months: string[]; vintages: string[]; rows: MonthlyRow[] };
export type Summary = {
  version: string; built_at: string; tables: Record<string, number>; plan: PlanData; funding: Funding; monthly: Monthly;
  as_of: string; annual: Fin[]; quarterly: Fin[]; segments: Segment[];
  waterfall: Record<WaterfallKey, Waterfall>;
  sales_performance: { source: string; period: string; volume: VolumeRow[]; price: PriceRow[] };
  facts: {
    fy2026_h1: { source: string; net_sales: number; operating_profit: number; net_income: number;
      prior: { operating_profit: number; net_sales: number; net_income: number }; forecast: { operating_profit: number; net_sales: number; net_income: number } };
    tariff_dates: { date: string; label: string; source: string }[];
    us_consolidated_sales_fy2025: { value: number; source: string };
  };
  marginal_profit: Record<"fy" | "q4", { effect_oku: number; delta_k_units: number; yen10k_per_unit: number }>;
  cockpit: Cockpit; capital: Capital; checks: Check[]; causal_summary: Effect[]; causal_path: PathRow[];
};

export async function loadSummary(): Promise<Summary> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/summary.json`);
  if (!res.ok) throw new Error(`summary.json を読み込めませんでした（HTTP ${res.status}）`);
  return res.json();
}

export const findEffect = (s: Summary, design: DesignKey, window: WindowKey, spec = "主分析"): Effect => {
  const hit = s.causal_summary.find((e) => e.design === design && e.window === window && e.spec === spec);
  if (!hit) throw new Error(`推定値がありません: ${design}/${window}/${spec}`);
  return hit;
};
