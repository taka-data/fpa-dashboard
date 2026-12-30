import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { amount, consolidated, costCut, elimination, exportLines, exportTotal, lines, regionRow, signedAmount, sortLines, volume } from "./cockpit";
import type { Summary } from "./data";
import { num, signed } from "./format";
import { months, monthlyYears, quarters } from "./monthly";
import { efficiency, frames, priorities, segmentLines } from "./status";
import { DEFAULT, type View, YEARS } from "./view";

const s: Summary = JSON.parse(readFileSync(new URL("../../public/data/summary.json", import.meta.url), "utf-8"));
const c = s.cockpit;
const view = (p: Partial<View> = {}): View => ({ ...DEFAULT, basis: "location", ...p });
const DONE = YEARS.filter((y) => y !== 2026);

describe("画面見本の数値", () => {
  it("所在地別の営業利益が、見本と同じ並び・同じ丸めになる", () => {
    const shown = sortLines(lines(c, view())!, "delta-desc").map((r) => [r.name, amount(r.cur, "oku"), amount(r.prev, "oku"), signedAmount(r.delta, "oku")]);
    expect(shown).toEqual([
      ["北米", "686.6", "−383.2", "+1,069.8"], ["欧州", "−541.4", "−987.7", "+446.3"], ["その他", "−52.4", "24.6", "−77.1"],
      ["アジア", "313.0", "572.7", "−259.7"], ["日本", "53.7", "1,337.1", "−1,283.5"]]);
  });
  it("連結営業利益と消去・調整", () => {
    const con = consolidated(c, 2025, "FY")!, el = elimination(c, 2025, "FY")!;
    expect([amount(con.cur, "oku"), signedAmount(con.delta, "oku")]).toEqual(["580.1", "−117.9"]);
    expect([signedAmount(el.cur, "oku"), signedAmount(el.delta, "oku")]).toEqual(["+120.6", "−13.8"]);
  });
  // 仕様書の「−30.4%」は二重丸め。42,030 ÷ 138,485 = 30.3499% なので −30.3% が正しい
  it("日本から米国への輸出と、別カードの台数", () => {
    const us = exportLines(c, 2025, "FY")!.find((r) => r.name === "North America/U.S.")!;
    expect([us.cur, us.prev, us.delta, us.loc]).toEqual([96455, 138485, -42030, "当期 T5、前期 L5"]);
    expect(signed((us.cur / us.prev - 1) * 100, 1)).toBe("−30.3");
    expect([volume(c.production, "米国", 2025, "FY")!.units, volume(c.market_sales, "米国", 2025, "FY")!.units]).toEqual([504812, 870154]);
  });
  it("欧州の費用2%削減と、損益ゼロに必要な削減率", () => {
    const r = costCut(regionRow(c, "欧州", 2025, "FY")!, 2);
    expect([num(r.cost / 100, 2), num(r.saved / 100, 2), num(r.after / 100, 2), num(r.breakEven, 2)]).toEqual(["17,717.62", "354.35", "−187.03", "3.06"]);
  });
});

it("選べるすべての期間で、地域の合計 + 消去 = 連結営業利益になる", () => {
  for (const fy of DONE) for (const period of fy === 2025 ? ["FY", "Q1", "Q2", "Q3", "Q4"] as const : ["FY"] as const) {
    const sum = lines(c, view({ fy, period }))!.reduce((a, r) => a + r.cur, 0) + elimination(c, fy, period)!.cur;
    expect(Math.abs(sum - consolidated(c, fy, period)!.cur), `${fy} ${period}`).toBeLessThanOrEqual(1);
  }
});
it("国別の輸出台数の合計が総計と一致する", () => {
  for (const [fy, period] of [[2025, "FY"], [2025, "Q3"], [2024, "FY"]] as const) expect(exportLines(c, fy, period)!.reduce((a, r) => a + r.cur, 0)).toBe(exportTotal(c, fy, period));
});
it("手元に無い期間は 0 ではなく null になる", () => {
  expect(lines(c, view({ basis: "customer", period: "Q1" }))).toBeNull();
  expect(lines(c, view({ basis: "market", fy: 2023 }))).toBeNull();
  expect(exportLines(c, 2022, "FY")).toBeNull();
});

it("丸めて0になる値に符号を付けない", () => { expect([num(-0.04, 1), signed(0.04, 1), signed(-0.4), signed(0)]).toEqual(["0.0", "0.0", "0", "0"]); });

describe("月次と四半期", () => {
  it("終わった年度は確定、進行中は速報とし、累計に両方を足さない", () => {
    expect(monthlyYears(s)).toEqual([2026, 2025, 2024]);
    for (const [fy, closed] of [[2025, true], [2026, false]] as const) {
      const r = months(s, "sales", "Total", fy);
      expect(r.length).toBe(closed ? 12 : 8);
      expect(r.every((x) => (x.fixed !== null) === closed)).toBe(true);
      expect(r.at(-1)!.ytd).toBe(r.reduce((a, x) => a + (x.fixed ?? x.flash!), 0));
    }
  });
  it("四半期の累計が通期に一致する", () => {
    expect(quarters(s, "op", "all", 2025).at(-1)!.ytd).toBeCloseTo(580.05, 1);
    expect(quarters(s, "op", "all", 2026)).toEqual([]);
  });
});
it("事業別の2行を足すと連結になる", () => {
  for (const fy of [2025, 2024]) expect(segmentLines(s, view({ fy }))!.reduce((a, r) => a + r.cur, 0) / 100).toBeCloseTo(consolidated(c, fy, "FY")!.cur / 100, 0);
});
it("どの条件でも、コックピットに壊れた値を出さない", () => {
  for (const fy of YEARS) for (const period of fy === 2026 ? ["H1"] as const : fy === 2025 ? ["FY", "Q1", "Q4"] as const : ["FY"] as const) for (const seg of ["all", "auto", "fin"] as const) for (const data of ["public", "demo"] as const) {
    const v = view({ fy, period, seg, data });
    expect(JSON.stringify([frames(s, v, 0), efficiency(s, v)]), JSON.stringify(v)).not.toMatch(/NaN|undefined|Infinity/);
  }
  expect(priorities(s)).toHaveLength(3);
});

describe("金額の丸め", () => {
  it("引き算の誤差で切り下げられず、画面の数字どうしが合う", () => {
    expect(signed(580.05 - 500, 1)).toBe("+80.1"); // 内部では 80.0499999…
    expect(num(580.05, 1)).toBe("580.1");
    expect(num(-0.04, 1)).toBe("0.0");
  });
});
