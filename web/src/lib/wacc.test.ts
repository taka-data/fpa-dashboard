import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Summary } from "./data";
import { apply, atLeverage, baseOf, DEMO, evaluate, gapOf, inputsOf, need, relever, remaining, scenarios, unlever } from "./wacc";
import { DEFAULT } from "./view";

const s: Summary = JSON.parse(readFileSync("public/data/summary.json", "utf8"));
const spread = { kind: "spread", value: 120 } as const;

describe("仕様 3.3 の架空例", () => {
  const rows = Object.fromEntries(scenarios(DEMO, inputsOf(DEMO, { ...DEFAULT })).map((r) => [r.key, r]));
  it.each([["now", 8, 7.12, 88, 8800, 32], ["A", 8, 6.98, 102, 10200, 18], ["B", 8, 6.8, 120, 12000, 0], ["C", 8.18, 6.98, 120, 12000, 0]])("%s", (k, roic, wacc, bp, eva, left) => {
    const r = rows[k];
    expect(r.result.roic * 100).toBeCloseTo(roic, 8);
    expect(r.result.wacc * 100).toBeCloseTo(wacc, 8);
    expect(r.result.spread).toBeCloseTo(bp, 6);
    expect(r.result.eva).toBeCloseTo(eva, 4);
    expect(r.left).toBeCloseTo(left, 6);
  });
  it("Kdだけで埋めるには114.29bp必要で、例の下限3%を割る", () => {
    const n = need(DEMO, gapOf(DEMO, spread));
    expect(n.kd).toBeCloseTo(114.2857, 3);
    expect(n.kdAfter! * 100).toBeCloseTo(2.857, 3);
    expect(n.belowFloor).toBe(true);
    expect(n.nopat).toBeCloseTo(3200, 6);
  });
  it("CはスプレッドではBと同じだが、WACCを32bp下げる目標には届かない", () => {
    expect(remaining(DEMO, rows.C.after, { kind: "wacc", value: 32 })).toBeCloseTo(18, 6);
    expect(remaining(DEMO, rows.B.after, { kind: "wacc", value: 32 })).toBe(0);
  });
});

describe("境界", () => {
  it("負債ゼロならKdは効かない", () => {
    const n = need({ ...DEMO, w: 0 }, 10);
    expect([n.kd, n.kdAfter, n.belowFloor]).toEqual([null, null, false]);
    expect(n.ke).toBeCloseTo(10, 9);
  });
  it("株主資本ゼロならKeは効かない", () => expect(need({ ...DEMO, w: 1 }, 10).ke).toBeNull());
  it("達成済みなら必要な変化はゼロ", () => {
    expect(gapOf(DEMO, { kind: "spread", value: 50 })).toBe(0);
    expect(need(DEMO, 0)).toMatchObject({ kd: 0, ke: 0, nopat: 0, belowFloor: false });
  });
  it("βの組み替えは往復で元に戻り、負債を減らすとKeが下がる", () => {
    expect(unlever(relever(0.8, 0.4, 0.3), 0.4, 0.3)).toBeCloseTo(0.8, 12);
    const m = { rf: 0.02, erp: 0.05, betaU: 0.8 };
    expect(atLeverage(DEMO, m, 0.2).ke).toBeLessThan(atLeverage(DEMO, m, 0.4).ke);
  });
});

describe("公開実績", () => {
  it("土台から計算したWACCと差が、パイプラインの値と一致する", () => {
    for (const [seg, name] of [["auto", "自動車"], ["fin", "販売金融"]] as const) {
      const r = evaluate(baseOf(s, { data: "public", seg })), p = s.capital.segments.find((x) => x.name === name && x.fy === 2025)!;
      expect(r.wacc).toBeCloseTo(p.wacc!, 5);
      expect(r.roic).toBeCloseTo(p.roic, 5);
      expect(Math.abs(r.eva - p.eva!)).toBeLessThan(100);
    }
  });
  it("初期値のCは、差をちょうどゼロにする", () => {
    const b = baseOf(s, { data: "public", seg: "auto" }), c = scenarios(b, inputsOf(b, DEFAULT)).find((r) => r.key === "C")!;
    expect(c.result.spread).toBeGreaterThanOrEqual(0); // 1億円単位に切り上げる
    expect(c.result.spread).toBeLessThan(0.3);
    expect(c.left).toBe(0);
  });
  it("WACCを50bp下げるのと、Kdを50bp下げるのは違う", () => {
    const b = baseOf(s, { data: "public", seg: "auto" });
    expect(need(b, 50).kd!).toBeGreaterThan(100);
    expect((evaluate(b).wacc - evaluate(apply(b, { kd: 50 })).wacc) * 1e4).toBeLessThan(25);
  });
});
