import type { Evidence } from "../charts/Figure";
import type { Summary } from "./data";
import { num, signed } from "./format";
import { type Basis, type Period, REGIONS, type Region, type Sort, type Unit, type View } from "./view";

/** 金額は百万円の整数で持ち、表示の直前にだけ丸める */
export type RegionRow = { name: string; fy: number; period: string; sales: number; op: number; cells: string };
export type VolumeRow = { name: string; fy: number; period: string; units: number; cell: string };
export type Cockpit = {
  basis_date: string; sheet_date: string; docs: { hist: string; sheet: string }; regions: RegionRow[];
  consolidated: { fy: number; period: string; sales: number; op: number }[];
  customers: { name: string; fy: number; value: number }[];
  exports: VolumeRow[]; production: VolumeRow[]; market_sales: VolumeRow[];
  segments: {
    customer_sales: { source: string; note: string };
    auto_operating_profit: { source: string; values: Record<string, number> };
    balance_sheet_fy2025: { source: string; assets: Record<string, number[]>; liabilities: Record<string, number[]> };
    third_party_debt: { source: string; values: Record<string, number> };
    tax_fy2025: { source: string; pretax: number; tax: number };
  };
};
export type SourceRef = { title: string; doc: string; loc: string; period: string; unit: string; kind: Evidence; formula?: string; note?: string; url?: string };
export type Line = { name: string; cur: number; prev: number; delta: number; loc: string };

export const periodName = (fy: number, p: Period | string = "FY"): string => `${fy + 1}年3月期 ${p === "FY" ? "通期" : p === "H1" ? "上期" : `第${p[1]}四半期`}`;
export const unitName: Record<Unit, string> = { oku: "億円", mil: "百万円" };
export const amount = (mil: number, u: Unit, digits = 1): string => (u === "oku" ? num(mil / 100, digits) : num(mil));
export const signedAmount = (mil: number, u: Unit, digits = 1): string => (u === "oku" ? signed(mil / 100, digits) : signed(mil));
export const money = (mil: number, u: Unit, digits = 1): string => amount(mil, u, digits) + unitName[u];
export const HIST_DOC = "主要財務値推移";
export const SHEET_DOC = "台数データシート";

const at = <T extends { fy: number; period: string }>(rows: T[], fy: number, period: string) => rows.filter((r) => r.fy === fy && r.period === period);
export const regionRow = (c: Cockpit, name: string, fy: number, period: string): RegionRow | undefined => at(c.regions, fy, period).find((r) => r.name === name);
export const volume = (rows: VolumeRow[], name: string, fy: number, period: string): VolumeRow | undefined => at(rows, fy, period).find((r) => r.name === name);

const pair = (name: string, cur: number, prev: number, loc: string): Line => ({ name, cur, prev, delta: cur - prev, loc });
/** 比較相手の呼び方。四半期は直前の四半期ではなく、前年の同じ四半期と比べる */
export const prevName = (p: Period | string): string => (p === "FY" ? "前期" : "前年同期");
const locPair = (p: Period | string, a: string, b: string) => `当期 ${a}、${prevName(p)} ${b}`;

/** 選んだ区分の、地域ごとの当期・前期・差。前期か当期が手元に無ければ null（0 とは区別する） */
export function lines(c: Cockpit, v: Pick<View, "basis" | "fy" | "period">): Line[] | null {
  const out: Line[] = [];
  for (const name of REGIONS) {
    if (v.basis === "customer") {
      const f = (fy: number) => c.customers.find((r) => r.name === name && r.fy === fy);
      const a = f(v.fy), b = f(v.fy - 1);
      if (v.period !== "FY" || !a || !b) return null;
      out.push(pair(name, a.value, b.value, ""));
    } else if (v.basis === "market") {
      const a = volume(c.market_sales, name, v.fy, v.period), b = volume(c.market_sales, name, v.fy - 1, v.period);
      if (!a || !b) return null;
      out.push(pair(name, a.units, b.units, locPair(v.period, a.cell, b.cell)));
    } else {
      const a = regionRow(c, name, v.fy, v.period), b = regionRow(c, name, v.fy - 1, v.period);
      if (!a || !b) return null;
      out.push(pair(name, a.op, b.op, locPair(v.period, a.cells.split("・")[1], b.cells.split("・")[1])));
    }
  }
  return out;
}

export function sortLines(rows: Line[], sort: Sort): Line[] {
  const [key, dir] = sort.split("-") as ["delta" | "cur", "asc" | "desc"];
  return [...rows].sort((a, b) => (dir === "asc" ? a[key] - b[key] : b[key] - a[key]));
}

export function consolidated(c: Cockpit, fy: number, period: string): Line | null {
  const [a] = at(c.consolidated, fy, period), [b] = at(c.consolidated, fy - 1, period);
  return a && b ? pair("連結", a.op, b.op, "") : null;
}
export function elimination(c: Cockpit, fy: number, period: string): Line | null {
  const a = regionRow(c, "消去", fy, period), b = regionRow(c, "消去", fy - 1, period);
  return a && b ? pair("消去・調整", a.op, b.op, locPair(period, a.cells.split("・")[1], b.cells.split("・")[1])) : null;
}

/** 売上高を固定し、営業費用（売上高 − 営業利益）を ratePct % 減らしたときの営業利益 */
export function costCut(r: Pick<RegionRow, "sales" | "op">, ratePct: number) {
  const cost = r.sales - r.op, saved = (cost * ratePct) / 100;
  return { cost, saved, after: r.op + saved, breakEven: (-r.op / cost) * 100 };
}

export const BASIS: Record<Basis, { title: string; head: string; note: (u: Unit) => string; unit: (u: Unit) => string; up: string; down: string }> = {
  location: { title: "所在地別の営業利益", head: "所在地", note: (u) => `内部取引を含む／消去前・${unitName[u]}`, unit: (u) => unitName[u], up: "増益", down: "減益" },
  customer: { title: "顧客所在地別の売上高", head: "顧客所在地", note: (u) => `外部顧客への売上高・${unitName[u]}`, unit: (u) => unitName[u], up: "増収", down: "減収" },
  market: { title: "仕向地別の売上台数", head: "仕向地", note: () => "連結売上台数・台", unit: () => "台", up: "増加", down: "減少" },
};

export function lineSource(c: Cockpit, v: View, rows: Line[]): SourceRef {
  const period = `${periodName(v.fy, v.period)}、${periodName(v.fy - 1, v.period)}`;
  const loc = rows.map((r) => `${r.name}: ${r.loc}`).join("\n");
  if (v.basis === "customer") return { title: "顧客所在地別の売上高", doc: "2026年3月期 決算短信", loc: "20ページ「地域別に区分した売上高に関する情報」", period, unit: "百万円", kind: "実績", formula: "前年差 = 当期 − 前期", note: c.segments.customer_sales.note };
  if (v.basis === "market") return { title: "仕向地別の連結売上台数", doc: `${SHEET_DOC}（${c.docs.sheet}）`, loc: `Consolidated Sales Volume\n${loc}`, period, unit: "台", kind: "実績", formula: "前年差 = 当期 − 前期", note: "欧州はルノー向けOEMを含む" };
  return {
    title: "所在地別の営業利益", doc: `${HIST_DOC}（${c.docs.hist}）`, loc: `39〜55行「連結損益計算書 所在地別」\n${loc}`, period, unit: "百万円", kind: "実績", formula: `前年差 = 当期 − ${prevName(v.period)}。丸め前の金額で計算`,
    note: "地域は当社とグループ会社の所在地。地域間の内部取引を含む。\n北米: 米国、カナダ、メキシコ／欧州: フランス、イギリス、スペイン他／アジア: 中国、タイ、インド他／その他: 大洋州、中近東、南アフリカ、メキシコを除く中南米",
  };
}

const AREA: Record<string, string> = { "North America": "北米", "Mid & South America": "中南米", "Middle East": "中東", Oceania: "大洋州", "Africa & Others": "アフリカ他" };
const DEST: Record<string, string> = {
  "North America/U.S.": "米国", "North America/Canada": "カナダ", "Mid & South America/Mexico": "メキシコ", "Mid & South America/Chile": "チリ", "Mid & South America/Others": "中南米その他",
  "Europe/Russia": "ロシア", "Europe/Others": "欧州（ロシアを除く）", "Asia/China": "中国", "Asia/Others": "アジア（中国を除く）", "Oceania/Australia": "オーストラリア", "Oceania/Others": "大洋州その他",
  "Middle East/Saudi Arabia": "サウジアラビア", "Middle East/UAE": "UAE", "Middle East/Others": "中東その他", "Africa & Others/Total": "アフリカ他",
};
export const destName = (key: string): string => DEST[key] ?? AREA[key.split("/")[0]] ?? key;

/** 仕向国ごとの輸出台数。小計は除き、両期とも0の国は省く */
export function exportLines(c: Cockpit, fy: number, period: string): Line[] | null {
  const cur = at(c.exports, fy, period).filter((r) => r.name in DEST);
  const out = cur.flatMap((r) => { const p = volume(c.exports, r.name, fy - 1, period); return p && (r.units || p.units) ? [pair(r.name, r.units, p.units, locPair(period, r.cell, p.cell))] : []; });
  return out.length ? out.sort((a, b) => b.cur - a.cur) : null;
}
export const exportTotal = (c: Cockpit, fy: number, period: string): number | undefined => volume(c.exports, "Grand Total/Grand Total", fy, period)?.units;

export const waterfallFor = (s: Summary, v: Pick<View, "fy" | "period">) =>
  v.fy !== 2025 ? null : v.period === "FY" ? s.waterfall.fy2025 : v.period === "Q4" ? s.waterfall.fy2025q4 : null;
export const isRegion = (v: string): v is Region => (REGIONS as readonly string[]).includes(v);

/** 2025年3月期と2026年3月期の8四半期。label は読み上げと表、tick は横軸の短い表記 */
export const QUARTERS = [2024, 2025].flatMap((fy) => (["Q1", "Q2", "Q3", "Q4"] as const).map((period, i) => ({ fy, period, label: `${fy + 1}年3月期 ${period}`, tick: [period, i ? undefined : `${fy + 1}/3`] as [string, string?] })));
