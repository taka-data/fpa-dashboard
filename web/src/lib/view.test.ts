import { describe, expect, it } from "vitest";
import { DEFAULT, format, parse, type View } from "./view";

const view = (p: Partial<View>): View => ({ ...DEFAULT, ...p });
describe("URL", () => {
  it("すべての条件を往復できる", () => {
    const v = view({ page: "bi", tab: "flows", fy: 2025, period: "Q3", seg: "auto", region: "日本", unit: "mil", dest: "Oceania/Australia", rate: 3.055602, sim: "wacc", target: 120, kd: 0, nopat: 1200, real: 40, q: "WACCを50bp下げるには？", ev: "tariff" });
    expect(parse(format(v))).toEqual(v);
    expect(format(DEFAULT)).toBe("#/cockpit");
  });
  it("不正な値は既定値に戻す", () => {
    expect(parse("#/nope?fy=1999&region=火星&rate=99&period=Q9&unit=x&seg=x&data=x&bp=-1&kd=x")).toEqual(DEFAULT);
    expect(parse("#/cockpit?fy=2020&period=Q2").period).toBe("FY");
  });
  it("進行中の年度は、上期と通期を取り違えない", () => { for (const p of ["FY", "Q1", "H1"]) expect(parse(`#/cockpit?fy=2026&period=${p}`).period).toBe("H1"); });
  it("前の版のリンクを、いまの画面に読み替える", () => {
    const at = (h: string) => { const v = parse(h); return [v.page, v.tab, v.sim, v.mode, v.ask]; };
    expect(at("#/capital")).toEqual(["bi", "capital", "", "", "black"]);
    expect(at("#/flows?dest=x")[1]).toBe("flows");
    expect(at("#/improve?region=欧州&rate=3")).toEqual(["cockpit", "perf", "cost", "", "black"]);
    expect(at("#/explorer")).toEqual(["genie", "perf", "", "sql", "black"]);
    expect(at("#/quality")[0]).toBe("arch");
    expect(at("#/cockpit?ask=kd")[4]).toBe("kd50");
  });
});
