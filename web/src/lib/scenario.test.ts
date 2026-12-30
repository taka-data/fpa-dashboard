import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Summary } from "./data";
import { niceTicks } from "./scale";
import { breakEvenRate, contributions, operatingProfit, planFrom, planLevers, usRiskOku } from "./scenario";

const s: Summary = JSON.parse(readFileSync(new URL("../../public/data/summary.json", import.meta.url), "utf-8"));
const plan = planFrom(s.waterfall.fy2026plan);

describe("施策シミュレーション", () => {
  it("初期値は会社見通しの営業利益と一致する", () => {
    expect(operatingProfit(plan, planLevers(plan), 0)).toBe(2000);
  });
  it("損益分岐の達成率を入れると営業利益がゼロになる", () => {
    const l = planLevers(plan);
    const r = breakEvenRate(plan, l, 0);
    expect(r).toBeCloseTo(0.596, 3);
    expect(operatingProfit(plan, { ...l, volumeMix: r, price: r, purchasing: r, otherCost: r }, 0)).toBeCloseTo(0, 6);
  });
  it("要因の合計が営業利益の増減と一致する（リスク込み）", () => {
    const l = { ...planLevers(plan), usVolumeRisk: true, fx: -1000 };
    const sum = contributions(plan, l, -900).reduce((a, c) => a + c.value, 0);
    expect(plan.base + sum).toBe(operatingProfit(plan, l, -900));
    expect(operatingProfit(plan, l, -900)).toBe(2000 - 800 - 900);
  });
  it("米国販売リスクは単位を誤らない（87万台 × −12% × 85.5万円 ≒ −890億円）", () => {
    expect(usRiskOku(870000, -0.12, 85.5)).toBeCloseTo(-892.6, 1);
    expect(usRiskOku(870000, 0.05, 85.5)).toBeCloseTo(0, 6);
  });
});

it("目盛りはデータの範囲を覆い、0 を含む", () => {
  const t = niceTicks(-4370, 7422);
  expect(t).toContain(0);
  expect(t[0]).toBeLessThanOrEqual(-4370);
  expect(t.at(-1)).toBeGreaterThanOrEqual(7422);
});
