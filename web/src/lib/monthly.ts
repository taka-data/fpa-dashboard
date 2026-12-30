import { segOp, segSales } from "./status";
import type { Measure, MonthlyRow, Summary } from "./data";
import type { Seg } from "./view";

export const REGION_JA: Record<string, string> = {
  Total: "世界計", "Japan Total": "日本", Japan: "日本", US: "米国", Canada: "カナダ", Mexico: "メキシコ", Europe: "欧州", China: "中国", Others: "その他", UK: "英国", "North America": "北米", "Middle East": "中東",
};
export const MEASURES: Record<Measure, string> = { sales: "世界販売台数", production: "生産台数", exports: "日本からの輸出台数" };

export type Period = { label: string; fixed: number | null; flash: number | null; used: number; ytd: number; updated: string };
const fyOf = (month: string) => Number(month.slice(0, 4)) - (Number(month.slice(5)) < 4 ? 1 : 0);
export const monthlyYears = (s: Summary): number[] => [...new Set(s.monthly.months.map(fyOf))].reverse();

/**
 * 月ごとの実績。年度が終わっていれば最新の改定値を確定、進行中なら速報とする。
 * 累計に入れるのは1つの月につき1つの値だけ（確定があれば確定、無ければ速報）で、両方は足さない。
 */
export function months(s: Summary, measure: Measure, region: string, fy: number): Period[] {
  const m = s.monthly, r = m.rows.find((x) => x.measure === measure && x.region === region) as MonthlyRow, at = m.months.flatMap((x, i) => (fyOf(x) === fy ? [i] : [])), closed = at.length === 12;
  let ytd = 0;
  return at.map((i) => {
    const fixed = closed ? r.latest[i] : null, flash = closed ? r.first[i] : r.latest[i], used = fixed ?? flash;
    ytd += used;
    return { label: `${m.months[i].slice(0, 4)}年${Number(m.months[i].slice(5))}月`, fixed, flash, used, ytd, updated: m.vintages[r.vintage[i]] };
  });
}

/** 金額は四半期でしか公表されていない（億円） */
export function quarters(s: Summary, kind: "op" | "sales", seg: Seg, fy: number): Period[] {
  const get = kind === "op" ? segOp : segSales;
  let ytd = 0;
  return (["Q1", "Q2", "Q3", "Q4"] as const).flatMap((q) => {
    const v = get(s, seg, fy, q);
    if (v === null) return [];
    ytd += v;
    return [{ label: `第${q[1]}四半期`, fixed: v, flash: null, used: v, ytd, updated: s.cockpit.basis_date }];
  });
}
