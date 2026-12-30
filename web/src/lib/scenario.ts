import type { Waterfall } from "./data";

/** 改善施策は「会社計画に対する達成率」、外部環境は「億円」で動かす。 */
export type Levers = {
  volumeMix: number; price: number; purchasing: number; otherCost: number;
  fx: number; tariff: number; materials: number; inflation: number;
  usVolumeRisk: boolean;
};
export type Plan = {
  base: number; planned: number;
  improvements: { volumeMix: number; price: number; purchasing: number; otherCost: number };
  externals: { fx: number; tariff: number; materials: number; inflation: number };
  oneOff: number; other: number;
};

export function planFrom(w: Waterfall): Plan {
  const d = (n: string) => {
    const hit = w.drivers.find((x) => x.name === n);
    if (!hit) throw new Error(`要因がありません: ${n}`);
    return hit;
  };
  const child = (n: string, c: string) => d(n).children.find((x) => x.name === c)?.value ?? 0;
  const purchasing = child("モノづくりコスト", "購買");
  return {
    base: w.start.value, planned: w.end.value,
    improvements: {
      volumeMix: child("販売パフォーマンス", "台数/構成"), price: child("販売パフォーマンス", "販売費用/価格改定"),
      purchasing, otherCost: d("モノづくりコスト").value - purchasing,
    },
    externals: { fx: d("為替").value, tariff: d("関税").value, materials: d("原材料").value, inflation: d("インフレーション").value },
    oneOff: d("一過性").value, other: d("その他").value,
  };
}

export const planLevers = (p: Plan): Levers => ({
  volumeMix: 1, price: 1, purchasing: 1, otherCost: 1, ...p.externals, usVolumeRisk: false,
});

/** 米国販売が推定区間の下限まで減った場合の利益影響（億円）。台数 × 減少率 × 1台あたり限界利益 */
export const usRiskOku = (usUnits: number, ciLow: number, yen10kPerUnit: number): number =>
  (usUnits * Math.min(ciLow, 0) * yen10kPerUnit * 1e4) / 1e8;

export function contributions(p: Plan, l: Levers, riskOku: number) {
  const i = p.improvements;
  return [
    { name: "台数・構成", value: i.volumeMix * l.volumeMix, kind: "施策" },
    { name: "価格・販売費用", value: i.price * l.price, kind: "施策" },
    { name: "購買コスト", value: i.purchasing * l.purchasing, kind: "施策" },
    { name: "その他コスト", value: i.otherCost * l.otherCost, kind: "施策" },
    { name: "為替", value: l.fx, kind: "外部" },
    { name: "関税", value: l.tariff, kind: "外部" },
    { name: "原材料", value: l.materials, kind: "外部" },
    { name: "インフレ", value: l.inflation, kind: "外部" },
    { name: "一過性の剥落", value: p.oneOff, kind: "固定" },
    { name: "その他", value: p.other, kind: "固定" },
    ...(l.usVolumeRisk ? [{ name: "米国販売減", value: riskOku, kind: "外部" }] : []),
  ];
}

export const operatingProfit = (p: Plan, l: Levers, riskOku: number): number =>
  p.base + contributions(p, l, riskOku).reduce((a, c) => a + c.value, 0);

/** 全施策を一律の達成率にしたとき、営業利益がゼロになる達成率 */
export function breakEvenRate(p: Plan, l: Levers, riskOku: number): number {
  const zero = operatingProfit(p, { ...l, volumeMix: 0, price: 0, purchasing: 0, otherCost: 0 }, riskOku);
  return -zero / Object.values(p.improvements).reduce((a, b) => a + b, 0);
}
