import type { Evidence } from "../charts/Figure";
import { costCut, type RegionRow, type SourceRef } from "./cockpit";
import { num, signed } from "./format";
import type { View } from "./view";

/** pipeline/capital.py の出力。金額は百万円、率は小数。null は未開示か未算定 */
export type SegmentRoic = {
  name: string; fy: number; op: number; interest: number; opening: number; closing: number; capital: number; profit: number; nopat: number;
  roic_pre: number; roic: number; wacc: number | null; spread: number | null; eva: number | null; required: number | null;
  roic_operating?: number; roic_ex_elimination?: number; roe?: number; equity_avg?: number; net_income?: number;
};
export type RegionRoic = {
  name: string; op: number; finance_op: number; finance_known: boolean; auto_op: number; auto_op_prev: number; ppe: number; working: number;
  capital: number; tax: number; roic: number; wacc: number; spread: number; eva: number; currency: string;
};
export type FinanceRoic = { country: string; company: string; op: number; interest: number; capital: number; tax: number; roic: number; wacc: number; spread: number; eva: number; roe: number; kd: number; ke: number };
export type CompanyRoic = { name: string; country: string; business: string; op: number | null; capital: number | null; roic: number | null; wacc?: number; spread?: number; roe: number | null; roa?: number; source: string; note: string };
export type CountryWacc = {
  country: string; region: string; units: number; rating: string; erp: number; country_spread: number; ke: number; kd: number; tax: number; wacc_usd: number; wacc_local: number | null;
  auto_roic: number | null; fin_roic: number | null; fin_wacc: number | null; fin_spread: number | null; plant: number | null; plant_company: string | null; required: number | null; negative_equity: number | null;
};
export type WaccCase = { name: string; rf: number; erp: number; beta: number; ke: number; kd: number; tax: number; equity: number; wacc: number };
type Linked = { source: string; url: string };
export type Capital = {
  fy: number;
  share: { price: number; base: number; dividends: number; tsr: number; shares: number; market_cap: number; pbr: number; equity: number; finance_equity: number };
  inputs: {
    auto_debt: number; auto_de: number; rf_usd: number; tax: number; us_wacc: number; credit: Linked & { spread: number };
    beta: Linked & { auto: { unlevered: number }; auto_parts: { unlevered: number }; finance: { unlevered: number } };
    bonds: Record<string, [number, string, string]>; company_rate: { value: number; source: string; note: string };
  };
  auto_cases: WaccCase[];
  finance_wacc: { ke: number; kd: number; tax: number; equity: number; wacc: number; beta_u: number; breakeven_beta_u: number };
  finance_method: { rate: number; add: number; ratio: number };
  segments: SegmentRoic[]; finance: FinanceRoic[]; regions: RegionRoic[];
  region_tie: { auto_total: number; elimination: number; finance_rest: number; auto_segment: number };
  countries: CountryWacc[]; companies: CompanyRoic[]; sources: Record<string, string>;
};

export type Row = { name: string; sub?: string; roic: number | null; wacc: number | null; eva?: number | null };
export const segment = (c: Capital, name: string, fy = c.fy): SegmentRoic | undefined => c.segments.find((r) => r.name === name && r.fy === fy);
export const regionRoic = (c: Capital, name: string): RegionRoic => c.regions.find((r) => r.name === name)!;
/** 通期の1年分だけを計算している。四半期の利益を年率に直すことはしない */
export const hasCapital = (c: Capital, v: Pick<View, "fy" | "period">): boolean => v.period === "FY" && v.fy === c.fy;

export const rate = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined ? "未開示" : `${num(v * 100, digits)}%`);
export const points = (v: number, digits = 1): string => `${signed(v * 100, digits)}pt`;
export const oku = (mil: number): string => `${num(mil / 100)}億円`;

export const segmentRows = (c: Capital): Row[] => ["自動車", "販売金融", "連結"].map((n) => segment(c, n)!).map((r) => ({ name: r.name, roic: r.roic, wacc: r.wacc, eva: r.eva }));
export const regionRows = (c: Capital): Row[] => c.regions.map((r) => ({ name: r.name, roic: r.roic, wacc: r.wacc, eva: r.eva }));
export const financeRows = (c: Capital): Row[] => c.finance.map((r) => ({ name: r.country, sub: r.company, roic: r.roic, wacc: r.wacc, eva: r.eva }));
export const companyRows = (c: Capital): Row[] => c.companies.map((r) => ({ name: r.name, sub: `${r.country}・${r.business}`, roic: r.roic, wacc: r.wacc ?? null, eva: r.capital !== null && r.spread !== undefined ? r.spread * r.capital : null }));

/** 地域の営業費用を ratePct % 減らしたときの、自動車の ROIC。減らした額はすべて自動車の利益になると置く */
export function roicAfterCut(r: RegionRoic, row: Pick<RegionRow, "sales" | "op">, ratePct: number): number {
  const op = r.auto_op + costCut(row, ratePct).saved;
  return (op > 0 ? op * (1 - r.tax) : op) / r.capital;
}
/** WACC と同じ利回りになる、税引前の営業利益 */
export const requiredOp = (c: Capital): number => segment(c, "自動車")!.required! / (1 - c.inputs.tax);

const PERIOD = "2026年3月期 通期。投下資本は期首と期末の平均、WACCは2026年3月末";
const src = (kind: Evidence, title: string, doc: string, loc: string, formula: string, note?: string, url?: string): SourceRef => ({ title, doc, loc, period: PERIOD, unit: "百万円、%", kind, formula, note, url });
/** 「資料名（書類番号） 箇所」を資料名と箇所に分ける */
const split = (s: string): [string, string] => { const i = s.indexOf("） "); return i < 0 ? [s, "—"] : [s.slice(0, i + 1), s.slice(i + 2)]; };

export const segmentSources = (c: Capital): SourceRef[] => [
  src("計算", "事業別のROIC", ...split(c.sources.segments),
    "ROIC = 税引後の利益 ÷ 投下資本\n投下資本 = 有利子負債 + 純資産\n税引後の利益 = 利益 × (1 − 税率)。赤字には税の軽減を見込まない\n販売金融と連結の利益 = 営業利益 + 売上原価に入っている支払利息",
    `自動車には消去を含む。自動車の投下資本は、販売金融への貸付金を差し引いた開示値で、現金を含む\n税率は、日本が日産の法定実効税率${num(c.inputs.tax * 100, 1)}%、販売金融は国ごとの税率の加重平均`),
  waccSource(c),
];
export const waccSource = (c: Capital): SourceRef =>
  src("試算", "WACC", "有価証券報告書、国債利回り、業種平均のβ", "このページの「WACCの前提」に一覧",
    "WACC = 株主資本の割合 × 株主資本コスト + 負債の割合 × 負債コスト × (1 − 税率)\n株主資本コスト = 国債利回りから信用リスク分を除いた金利 + β × 国別の株式リスクプレミアム\nβ = 業種平均の負債なしβ × (1 + (1 − 税率) × 負債 ÷ 株主資本)",
    `自動車の資本構成は、第三者借入${oku(c.inputs.auto_debt)}と時価総額${oku(c.share.market_cap)}から計算。時価総額には販売金融の価値も含まれる`);
export const regionSources = (c: Capital): SourceRef[] => [
  src("試算", "地域別の自動車の利益", ...split(c.sources.location_operating_profit), "自動車の利益 = 所在地別の営業利益 − その地域の販売金融会社の営業利益",
    `販売金融会社の営業利益は ${c.sources.finance_companies}。海外は期中平均レートで円に換算\n国別に開示の無い販売金融の利益${oku(c.region_tie.finance_rest)}は、どの地域からも引いていない`),
  src("試算", "地域別の投下資本", ...split(c.sources.ppe_by_location), "投下資本 = 有形固定資産 + 運転資本\n運転資本 = 売上債権 + 棚卸資産 − 仕入債務。地域の売上高の比で配分",
    "有形固定資産から販売金融のリース車両を除いた。日本は日産フィナンシャルサービスの開示値、残りは北米とみなした\n現金や投資有価証券は地域に分けられないため含まない。事業別のROICとは分母が違う"),
  waccSource(c),
];
export const financeSources = (c: Capital): SourceRef[] => [
  src("試算", "販売金融の国別ROIC", ...split(c.sources.finance_companies), "ROIC = (営業利益 + 支払利息) × (1 − 税率) ÷ 投下資本\n投下資本 = 総資産 × 販売金融全体での比率",
    `販売金融全体では、投下資本が総資産の${num(c.finance_method.ratio * 100, 1)}%\n海外の支払利息は国別に未開示。各国の国債利回りに一律${num(c.finance_method.add * 100, 2)}%を足し、海外合計の支払利息と合わせた\n日本は、日産フィナンシャルサービスの有価証券報告書から直接計算`),
  waccSource(c),
];
export const countrySources = (c: Capital): SourceRef[] => [
  src("試算", "国別のWACC", c.sources.country_risk, "国別の格付け、株式リスクプレミアム、法人税率", "負債コスト = 国債から信用リスク分を除いた金利 + 国の信用スプレッド + 日産の社債の上乗せ金利", "βと資本構成は全世界で同じ。国の違いは、リスクプレミアム、税率、金利だけ", "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/ctryprem.html"),
  src("実績", "主要な子会社の設備", ...split(c.sources.plants), "必要な利益 = 設備の簿価（期首と期末の平均） × 米ドル建てのWACC", "使用権資産を含む"),
  src("実績", "子会社の債務超過", ...split(c.sources.negative_equity), "—", "重要な債務超過として開示された会社だけ"),
  src("実績", "国別の小売台数", "台数データシート", "Global Retail Volume Detail", "—"),
];
export const companySources = (c: Capital): SourceRef[] => c.companies.map((r) => src(r.roic === null ? "実績" : "計算", r.name, ...split(r.source), r.roic === null ? "—" : "ROIC = (営業利益 + 営業費用に入っている支払利息) × (1 − 税率) ÷ (有利子負債 + 純資産)", r.note));
