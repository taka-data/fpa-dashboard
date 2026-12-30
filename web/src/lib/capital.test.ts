import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { companyRows, financeRows, hasCapital, points, rate, regionRoic, regionRows, requiredOp, roicAfterCut, segment, segmentRows } from "./capital";
import { regionRow } from "./cockpit";
import type { Summary } from "./data";
import { REGIONS } from "./view";

const s: Summary = JSON.parse(readFileSync(new URL("../../public/data/summary.json", import.meta.url), "utf-8"));
const c = s.capital;

describe("ROICとWACC", () => {
  it("画面に出す自動車事業の値", () => {
    const a = segment(c, "自動車")!;
    expect([rate(a.roic), rate(a.wacc), points(a.spread!)]).toEqual(["−5.5%", "9.0%", "−14.4pt"]);
    expect(requiredOp(c) * (1 - c.inputs.tax)).toBeCloseTo(a.capital * a.wacc!, -1);
  });
  it("経済利益は、差と投下資本の積になる", () => {
    for (const r of [...c.segments.filter((x) => x.wacc !== null), ...c.regions, ...c.finance]) expect(Math.abs(r.spread! * r.capital - r.eva!)).toBeLessThan(20);
  });
  it("地域の損益が、所在地別の開示値から始まっている", () => {
    for (const n of REGIONS) expect(regionRoic(c, n).op, n).toBe(regionRow(s.cockpit, n, 2025, "FY")!.op);
  });
  it("未開示の会社は 0 にせず、空のまま渡す", () => {
    const na = companyRows(c).at(-1)!;
    expect([na.roic, na.wacc, na.eva, rate(na.roic)]).toEqual([null, null, null, "未開示"]);
    expect([segmentRows(c).length, regionRows(c).length, financeRows(c).length]).toEqual([3, 5, 5]);
  });
  it("比べられるのは、2026年3月期の通期だけ", () => {
    expect([hasCapital(c, { fy: 2025, period: "FY" }), hasCapital(c, { fy: 2025, period: "Q1" }), hasCapital(c, { fy: 2024, period: "FY" })]).toEqual([true, false, false]);
    expect(segment(c, "自動車", 2024)!.wacc).toBeNull();
  });
  it("費用を減らすとROICが上がり、黒字になった分には税がかかる", () => {
    const r = regionRoic(c, "日本"), row = regionRow(s.cockpit, "日本", 2025, "FY")!;
    expect(roicAfterCut(r, row, 0)).toBeCloseTo(r.roic, 5);
    const op = r.auto_op + (row.sales - row.op) * 0.02;
    expect(op).toBeGreaterThan(0);
    expect(roicAfterCut(r, row, 2)).toBeCloseTo((op * (1 - r.tax)) / r.capital, 8);
  });
});
