import type { Evidence, TableData } from "../charts/Figure";
import { rate, regionRoic, regionSources, segment, segmentSources, waccSource } from "./capital";
import { type Line, BASIS, costCut, destName, lineSource, lines, money, periodName, prevName, regionRow, SHEET_DOC, signedAmount, type SourceRef, volume, waterfallFor } from "./cockpit";
import type { Summary } from "./data";
import { num, signed, signedPct } from "./format";
import { SEG_NAME } from "./status";
import { type AskId, type Page, type Region, REGIONS, type View } from "./view";
import { apply, baseOf, evaluate, FORMULA_VERSION, need } from "./wacc";

export type Fact = { label: string; value: string; kind: Evidence };
/** 社内データが無くて答えられない質問に必要な表。0件とは区別する */
export type MissingTable = { table: string; keys: string; use: string };
/** SQL の結果のうち、画面の値と照合する欄。row と col は0から数える */
export type Expect = { label: string; row: number; col: number; value: number; tol: number };
export type Next = { label: string; page: Page; patch: Partial<View> };
/** 回答の形。文字列と数値だけで持ち、LLM の出力でも同じ形を返せるようにしている */
export type Answer = {
  id: string; ask: AskId; q: string; scope: string; version: string;
  lead: string; steps: string[]; table?: TableData & { caption: string }; facts: Fact[]; gaps: string[]; missing?: MissingTable[]; nexts: Next[];
  sql?: string; expect?: Expect[]; calc?: string; assumptions: string[]; sources: SourceRef[];
};
export type Ctx = { s: Summary; v: View };
type Draft = Omit<Answer, "id" | "ask" | "version" | "scope" | "facts" | "assumptions" | "sources" | "gaps" | "nexts"> & Partial<Pick<Answer, "scope" | "facts" | "assumptions" | "sources" | "gaps" | "nexts">>;

/** 同じ質問・同じ条件・同じデータ版なら、いつ開いても同じIDになる */
export function resultId(...parts: (string | number)[]): string {
  let h = 0x811c9dc5;
  for (const c of parts.join("|")) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193); }
  return `A-${(h >>> 0).toString(16).padStart(8, "0")}`;
}

const loc = (v: View): View => ({ ...v, basis: "location" });
const own = ({ s, v }: Ctx): { r: Line; all: Line[] } | null => { const all = lines(s.cockpit, loc(v)); return all && { r: all.find((l) => l.name === v.region)!, all }; };
const pres = (page: string, title: string, period: string, note?: string): SourceRef => ({ title, doc: "日産「2025年度決算報告」資料", loc: `${page}ページ`, period, unit: "億円", kind: "会社説明", note });
const toFY: Next = { label: "2026年3月期 通期に切り替える", page: "genie", patch: { fy: 2025, period: "FY" } };
const none = (q: string, what: string): Draft => ({ q, lead: `${what}は、手元の資料にありません。`, steps: ["対象の期間のデータを探す → 該当なし"], gaps: ["2026年3月期の通期では回答できます。"], nexts: [toFY] });
const US = "North America/U.S.", toUs: Next = { label: "国・商流で確認する", page: "bi", patch: { tab: "flows", dest: US, dir: "out" } };
const toCapital: Next = { label: "計算の前提と感応度を見る", page: "bi", patch: { tab: "capital" } };
const per = (v: View) => (v.period === "FY" ? "period = 'FY'" : `period = '${v.period}'`);
const regionSql = (v: View, metrics: string[]): string =>
  `SELECT fiscal_year,\n${metrics.map((m) => `       max(value) FILTER (WHERE metric = '${m}') / 100 AS ${m}_oku`).join(",\n")}\nFROM financials\nWHERE segment = '所在地:${v.region}' AND ${per(v)}\n  AND fiscal_year IN (${v.fy}, ${v.fy - 1})\nGROUP BY fiscal_year\nORDER BY fiscal_year DESC;`;

function changeQ({ s, v }: Ctx): string {
  const o = own({ s, v });
  if (!o) return `${v.region}の利益はどう変わった？`;
  const { cur, prev } = o.r;
  return `${v.region}${cur < 0 && prev < 0 ? "の赤字は拡大した？" : cur < 0 ? "は赤字に転じた？" : prev < 0 ? "は黒字に戻った？" : "の利益は増えた？"}`;
}
function change(c: Ctx): Draft {
  const { s, v } = c, q = changeQ(c), o = own(c);
  if (!o) return none(q, "この期間の所在地別の損益");
  const { cur, prev, delta } = o.r, m = (x: number) => money(Math.abs(x), v.unit), p = prevName(v.period);
  const head = cur < 0 ? `営業損失は${m(cur)}。` : `営業利益は${m(cur)}。`;
  const move = cur < 0 && prev < 0 ? (delta >= 0 ? `赤字幅は${p}から${m(delta)}縮小しました。` : `赤字幅は${p}から${m(delta)}広がりました。`)
    : cur < 0 ? `${p}の黒字${m(prev)}から赤字に転じました。` : prev < 0 ? `${p}の赤字${m(prev)}から黒字に転じました。` : `${p}から${m(delta)}${delta >= 0 ? "増えました" : "減りました"}。`;
  const worst = o.all.reduce((a, b) => (b.delta < a.delta ? b : a));
  const rank = worst.delta >= 0 ? "" : worst.name === v.region ? "減益幅は5地域で最大です。" : `減益幅が最大の地域は${worst.name}です。`;
  return {
    q, lead: head + move + rank, steps: ["所在地別の営業利益を2期分取得", `当期から${p}を差し引く`, "5地域の減益幅を並べて比べる"],
    table: { caption: `所在地別の営業利益（億円）`, columns: ["地域", "当期", p, "差"], rows: o.all.map((r) => [r.name, num(r.cur / 100, 1), num(r.prev / 100, 1), signed(r.delta / 100, 1)]) },
    gaps: ["地域間の内部取引を含む金額です。増減の要因は、所在地別には開示されていません。"], nexts: [{ label: "コックピットで所在地別の増減を見る", page: "cockpit", patch: { sub: "delta", basis: "location" } }],
    sql: regionSql(v, ["operating_profit"]), expect: [{ label: "当期の営業利益（億円）", row: 0, col: 1, value: cur / 100, tol: 0.01 }, { label: `${p}の営業利益（億円）`, row: 1, col: 1, value: prev / 100, tol: 0.01 }],
    sources: [lineSource(s.cockpit, loc(v), [o.r])],
  };
}

function margin({ s, v }: Ctx): Draft {
  const q = `${v.region}の営業利益率は？`, a = regionRow(s.cockpit, v.region, v.fy, v.period), b = regionRow(s.cockpit, v.region, v.fy - 1, v.period), o = own({ s, v });
  if (!a || !b || !o) return none(q, "この期間の所在地別の損益");
  const p = (r: { op: number; sales: number }) => `${num((r.op / r.sales) * 100, 1)}%`;
  return {
    q, lead: `${p(a)}です。${prevName(v.period)}は${p(b)}でした。`, steps: ["所在地別の売上高と営業利益を取得", "営業利益 ÷ 売上高（内部取引を含む）を計算"],
    facts: [{ label: "売上高（内部取引を含む）", value: `${money(a.sales, v.unit)}（前年差 ${signedAmount(a.sales - b.sales, v.unit)}）`, kind: "実績" }, { label: "営業利益", value: `${money(a.op, v.unit)}（前年差 ${signedAmount(a.op - b.op, v.unit)}）`, kind: "実績" }],
    gaps: ["分母には、グループ内の売上も含まれます。外部顧客への売上高で割った値ではありません。"], nexts: [],
    sql: regionSql(v, ["net_sales", "operating_profit"]), expect: [{ label: "売上高（億円）", row: 0, col: 1, value: a.sales / 100, tol: 0.01 }, { label: "営業利益（億円）", row: 0, col: 2, value: a.op / 100, tol: 0.01 }],
    sources: [{ ...lineSource(s.cockpit, loc(v), [o.r]), title: "所在地別の売上高と営業利益", loc: `当期 ${a.cells}、${prevName(v.period)} ${b.cells}`, kind: "計算", formula: "営業利益率 = 営業利益 ÷ 売上高（内部取引を含む）" }],
  };
}

function breakeven({ s, v }: Ctx): Draft {
  const q = `${v.region}の黒字化に必要な費用削減率は？`, a = regionRow(s.cockpit, v.region, v.fy, v.period), o = own({ s, v });
  if (!a || !o) return none(q, "この期間の所在地別の損益");
  const c = costCut(a, 0), sources: SourceRef[] = [{ ...lineSource(s.cockpit, loc(v), [o.r]), title: "損益ゼロに必要な削減率", loc: `当期 ${a.cells}`, kind: "試算", formula: "営業費用 = 売上高 − 営業利益\n必要な削減率 = 営業損失 ÷ 営業費用", note: "売上高は変わらないと仮定" }];
  const sql = regionSql(v, ["net_sales", "operating_profit"]), expect = [{ label: "営業利益（億円）", row: 0, col: 2, value: a.op / 100, tol: 0.01 }];
  if (a.op >= 0) return { q, lead: `${v.region}は営業黒字です。`, steps: ["所在地別の営業利益を取得"], facts: [{ label: "営業利益", value: money(a.op, v.unit), kind: "実績" }], sql, expect, sources };
  return {
    q, lead: `売上が変わらなければ、営業費用の約${num(c.breakEven, 2)}%です。`, steps: ["所在地別の売上高と営業利益を取得", "営業費用 = 売上高 − 営業利益", "営業損失 ÷ 営業費用 を計算"],
    facts: [{ label: "営業損失", value: money(-a.op, v.unit), kind: "実績" }, { label: "営業費用（売上高 − 営業利益）", value: money(c.cost, v.unit), kind: "計算" }],
    gaps: ["どの費用を減らせるかは、費目別の内訳が未開示のため分かりません。"], assumptions: ["売上高は変わらない", "削減のための一時費用は含まない"],
    nexts: [{ label: "費用削減率を変えて比べる", page: "genie", patch: { sim: "cost" } }], sql, expect, calc: `${num(-a.op / 100, 2)} ÷ ${num(c.cost / 100, 2)} = ${num(c.breakEven, 2)}%`, sources,
  };
}

/** 販売パフォーマンスの開示区分との対応。1つに決まらない地域は載せない */
const SP: Partial<Record<Region, string[]>> = { 日本: ["日本"], 欧州: ["欧州"], 北米: ["米国", "メキシコ・カナダ"] };
function breakdown({ s, v }: Ctx): Draft {
  const o = own({ s, v }), q = `${v.region}の${o && o.r.delta < 0 ? "減益" : "増益"}の内訳は？`, names = SP[v.region];
  if (!o) return none(q, "この期間の所在地別の損益");
  const head = "所在地別の増減要因は未開示です。", total: Fact = { label: `${v.region}の営業利益の前年差`, value: `${signedAmount(o.r.delta, v.unit)}${BASIS.location.unit(v.unit)}`, kind: "計算" };
  const common = { q, sql: regionSql(v, ["operating_profit"]), expect: [{ label: "当期の営業利益（億円）", row: 0, col: 1, value: o.r.cur / 100, tol: 0.01 }] };
  if (v.fy !== 2025 || v.period !== "FY" || !names)
    return { ...common, lead: head, steps: ["所在地別の営業利益の差を計算", "地域別の販売要因を探す → 該当なし"], facts: [total], gaps: [names ? "会社が地域別に示した販売要因も、この期間の分は手元にありません。" : "会社が地域別に示した販売要因では「その他」にまとめられ、この地域だけの金額は分かりません。"], sources: [lineSource(s.cockpit, loc(v), [o.r])] };
  const sp = s.sales_performance, sum = (rows: { region: string; total: number }[]) => rows.filter((r) => names.includes(r.region)).reduce((a, r) => a + r.total, 0);
  return {
    ...common, lead: `${head}会社が地域別に示しているのは、販売に関わる要因だけです。`, steps: ["所在地別の営業利益の差を計算", `販売パフォーマンスの地域別内訳から${names.join("、")}を抽出`, "区分が一致すると確認できないため、差し引きはしない"],
    facts: [total, { label: `台数・構成（${names.join("、")}）`, value: `${signed(sum(sp.volume))}億円`, kind: "会社説明" }, { label: `販売費用・価格改定（${names.join("、")}）`, value: `${signed(sum(sp.price))}億円`, kind: "会社説明" }],
    gaps: ["販売要因の地域区分が所在地別と同じとは確認できないため、残りの要因の額は求められません。", "原価、関税の負担、地域間の取引価格の影響は未開示です。"],
    nexts: [{ label: "連結の増減要因を見る", page: "bi", patch: { tab: "variance" } }], sources: [lineSource(s.cockpit, loc(v), [o.r]), pres("41", "販売パフォーマンスの地域別内訳", "2026年3月期 通期（対前年）")],
  };
}

const tariffSql = (v: View) => `SELECT driver, sum(value_oku) AS oku\nFROM waterfall\nWHERE statement = '${v.period === "FY" ? "fy2025" : "fy2025q4"}'\nGROUP BY driver\nORDER BY driver = '関税' DESC, oku;`;
function tariff({ s, v }: Ctx): Draft {
  const o = own({ s, v }), w = waterfallFor(s, v), q = `${v.region}の${o && o.r.delta < 0 ? "減益" : "増減"}は米国関税のせい？`;
  if (!o || !w) return none(q, "この期間の関税の影響額");
  const t = w.drivers.find((d) => d.name === "関税")!.value;
  return {
    q, lead: `連結への影響は${num(Math.abs(t))}億円の減益です。${v.region}への帰属額は確認できません。`, steps: ["会社の増減分析から関税の影響額を取得", "所在地別の営業利益の差と並べる", "地域への配分は開示が無いため計算しない"],
    facts: [{ label: "米国関税の影響（連結）", value: `${signed(t)}億円`, kind: "会社説明" }, { label: `${v.region}の営業利益の前年差`, value: `${signedAmount(o.r.delta, v.unit)}${BASIS.location.unit(v.unit)}`, kind: "計算" }],
    gaps: ["地域別と輸出国別の配分は未開示です。"], nexts: [toUs], sql: tariffSql(v), expect: [{ label: "関税の影響（億円）", row: 0, col: 1, value: t, tol: 0.5 }],
    sources: [pres(v.period === "FY" ? "5" : "29", "営業利益の増減分析", `${periodName(v.fy, v.period)}（対前年）`), lineSource(s.cockpit, loc(v), [o.r])],
  };
}
const exportSql = (v: View, country = "U.S.") => `SELECT fiscal_year, units\nFROM exports_by_country\nWHERE country = '${country}' AND ${per(v)}\n  AND fiscal_year IN (${v.fy}, ${v.fy - 1})\nORDER BY fiscal_year DESC;`;
const exportRef = (s: Summary, v: View, a: { cell: string }, b: { cell: string }): SourceRef => ({ title: "日本からの輸出台数（米国向け）", doc: `${SHEET_DOC}（${s.cockpit.docs.sheet}）`, loc: `NML Export Volume 当期 ${a.cell}、${prevName(v.period)} ${b.cell}`, period: `${periodName(v.fy, v.period)}、${periodName(v.fy - 1, v.period)}`, unit: "台", kind: "実績" });

function tariffRoute({ s, v }: Ctx): Draft {
  const q = "関税の影響のうち、日本→米国に帰属する額は？", w = waterfallFor(s, v), a = volume(s.cockpit.exports, US, v.fy, v.period), b = volume(s.cockpit.exports, US, v.fy - 1, v.period);
  if (!w || !a || !b) return none(q, "この期間の関税の影響額");
  const t = w.drivers.find((d) => d.name === "関税")!.value;
  return {
    q, lead: `算定できません。連結への影響は${num(Math.abs(t))}億円の減益ですが、輸出国別の配分は未開示です。`, scope: `${periodName(v.fy, v.period)}／日本 → 米国`,
    steps: ["会社の増減分析から関税の影響額を取得", "日本から米国への輸出台数を取得", "台数と影響額を結ぶ単価（課税価格、税率、負担割合）を探す → 該当なし"],
    facts: [{ label: "米国関税の影響（連結）", value: `${signed(t)}億円`, kind: "会社説明" }, { label: "日本 → 米国の輸出台数", value: `${num(a.units)}台（${prevName(v.period)} ${num(b.units)}台）`, kind: "実績" }],
    gaps: ["メキシコ・カナダから米国への輸出と、部品にかかる関税も、連結の影響額に含まれます。台数で按分すると誤った額になります。"],
    missing: [{ table: "fact_trade（商流）", keys: "車種 × 原産地 × 輸出元 × 輸入先 × 月", use: "課税価格、適用税率、輸入者、部品の原産地" }, { table: "関税の負担", keys: "商流 × 月", use: "会社、取引先、顧客の負担割合と、還付の見込み" }],
    nexts: [toUs, { label: "台数への影響の推定を見る", page: "bi", patch: { tab: "causal" } }], sql: exportSql(v), expect: [{ label: "当期の輸出台数", row: 0, col: 1, value: a.units, tol: 0 }, { label: `${prevName(v.period)}の輸出台数`, row: 1, col: 1, value: b.units, tol: 0 }],
    sources: [pres(v.period === "FY" ? "5" : "29", "営業利益の増減分析", `${periodName(v.fy, v.period)}（対前年）`), exportRef(s, v, a, b)],
  };
}
function exportOut({ s, v }: Ctx): Draft {
  const q = "日本から米国への輸出は？", a = volume(s.cockpit.exports, US, v.fy, v.period), b = volume(s.cockpit.exports, US, v.fy - 1, v.period);
  if (!a || !b) return none(q, "この期間の国別の輸出台数");
  return {
    q, lead: `${num(a.units)}台です。${prevName(v.period)}の${num(b.units)}台から${signedPct(a.units / b.units - 1, 1)}でした。`, scope: `${periodName(v.fy, v.period)}／日本 → 米国`, steps: ["仕向国別の輸出台数を2期分取得", "前年比を計算"],
    gaps: ["関税との因果関係は、この数字だけでは確認できません。"], nexts: [toUs, { label: "関税の影響の推定を見る", page: "bi", patch: { tab: "causal" } }],
    sql: exportSql(v), expect: [{ label: "当期の輸出台数", row: 0, col: 1, value: a.units, tol: 0 }, { label: `${prevName(v.period)}の輸出台数`, row: 1, col: 1, value: b.units, tol: 0 }], sources: [exportRef(s, v, a, b)],
  };
}
const exportIn = (): Draft => ({ q: "米国から日本への輸出は？", scope: "米国 → 日本", lead: "未取得です。手元の資料は、日本からの輸出だけを収録しています。", steps: ["米国から日本への輸出を探す → 該当なし", "逆方向の台数では代用しない"], gaps: ["会社が開示していないという意味ではありません。"], nexts: [{ ...toUs, label: "日本から米国への輸出を見る" }] });

function roic({ s, v }: Ctx): Draft {
  const r = regionRoic(s.capital, v.region);
  return {
    q: `${v.region}の自動車のROICは、WACCを上回っている？`, scope: `2026年3月期 通期／自動車／${v.region}`, lead: `${r.spread >= 0 ? "上回っています" : "下回っています"}。ROICは${rate(r.roic)}、WACCは${rate(r.wacc)}です。`,
    steps: ["所在地別の営業利益から、販売金融会社の利益を除く", "有形固定資産に、売上高の比で配分した運転資本を足す", "税引後の利益 ÷ 投下資本 を計算し、WACCと比べる"],
    facts: [{ label: `所在地別の営業利益（${v.region}）`, value: money(r.op, v.unit), kind: "実績" }, { label: "うち販売金融会社", value: r.finance_known ? money(r.finance_op, v.unit) : "未開示", kind: "試算" },
      { label: "自動車の営業利益", value: money(r.auto_op, v.unit), kind: "試算" }, { label: "平均投下資本（有形固定資産と運転資本）", value: money(r.capital, v.unit), kind: "試算" }],
    gaps: ["運転資本は地域別に開示されていないため、売上高の比で配分しました。現金や投資有価証券は分母に入れていません。", ...(r.name === "欧州" ? ["減損で投下資本が小さくなっているため、ROICは極端に低く出ます。"] : r.name === "アジア" ? ["国別に開示の無い販売金融の利益が含まれるため、実際のROICはこれより低い可能性があります。"] : [])],
    assumptions: ["運転資本は地域の売上高に比例する", "赤字には税の軽減を見込まない"], nexts: [{ ...toCapital, label: "事業別・国別と比べる" }],
    sql: `SELECT name, auto_op / 100 AS auto_op_oku, capital / 100 AS capital_oku,\n       round(100 * roic, 1) AS roic_pct, round(100 * wacc, 1) AS wacc_pct\nFROM roic_regions\nORDER BY name = '${v.region}' DESC;`, expect: [{ label: "ROIC（%）", row: 0, col: 3, value: r.roic * 100, tol: 0.051 }, { label: "WACC（%）", row: 0, col: 4, value: r.wacc * 100, tol: 0.051 }], sources: regionSources(s.capital),
  };
}

const segSql = (name: string) => `SELECT name, op / 100 AS op_oku, nopat / 100 AS nopat_oku, capital / 100 AS capital_oku,\n       required / 100 AS required_oku, eva / 100 AS eva_oku\nFROM roic_segments\nWHERE fy = 2025\nORDER BY name = '${name}' DESC;`;
/** 営業黒字化とスプレッドの黒字化 */
function black({ s, v }: Ctx): Draft {
  const q = "営業黒字化と、スプレッドの黒字化は同じ？";
  if (v.data === "demo") {
    const b = baseOf(s, v), r = evaluate(b), o = (x: number) => `${num(x / 100)}億円`;
    return { q, lead: `違います。モデル企業は${o(b.nopat)}の利益を出していますが、資本コストは${o(b.capital * r.wacc)}です。`, steps: ["税引後の利益を確認", "平均投下資本 × WACC を計算", "2つを差し引く"], calc: `${num(b.nopat / 100)} − ${num(b.capital / 100)} × ${num(r.wacc * 100, 2)}% = ${o(r.eva)}`, facts: [{ label: "税引後の利益（NOPAT）", value: o(b.nopat), kind: "試算" }, { label: "資本コスト（投下資本 × WACC）", value: o(b.capital * r.wacc), kind: "試算" }, { label: "経済利益", value: o(r.eva), kind: "試算" }], gaps: ["架空の値です。"], nexts: [{ label: "目標から逆算する", page: "genie", patch: { sim: "wacc" } }] };
  }
  const name = SEG_NAME[v.seg], r = segment(s.capital, name)!, o = (x: number) => `${num(x / 100)}億円`, t = v.seg === "fin" ? s.capital.finance_wacc.tax : s.capital.inputs.tax;
  const lead = r.op < 0 ? `違います。${name}は営業赤字${o(-r.op)}ですが、それを埋めただけでは足りません。資本コストに届くには、税引後で${o(r.required!)}の利益が必要です。`
    : r.eva! < 0 ? `違います。${name}は営業黒字${o(r.op)}ですが、税引後の利益は資本コストに${o(-r.eva!)}届いていません。` : `違います。ただし${name}は両方を満たしています。税引後の利益が資本コストを${o(r.eva!)}上回ります。`;
  return {
    q, scope: `2026年3月期 通期／${name}`, lead, steps: ["営業利益を取得", "事業の利益に直し、税を差し引いてNOPATを計算（赤字には税の軽減を見込まない）", "平均投下資本 × WACC を計算", "NOPATから差し引く"],
    table: { caption: "3つの黒字の違い（億円）", columns: ["段階", "金額", "黒字になる条件"], rows: [["営業利益", num(r.op / 100), "0を超える"], ["税引後の事業の利益（NOPAT）", num(r.nopat / 100), "0を超える"], ["投下資本 × WACC", num(r.required! / 100), "—"], ["経済利益（スプレッド × 投下資本）", num(r.eva! / 100), "NOPATが資本コストを超える"]] },
    gaps: ["WACCは前提を置いた試算です。自動車では、前提を変えると7.9%から10.9%の幅があります。"], calc: `${num(r.capital / 100, 1)} × ${num(r.wacc! * 100, 4)}% = ${num((r.capital * r.wacc!) / 100, 1)}\n${num(r.nopat / 100, 1)} − ${num((r.capital * r.wacc!) / 100, 1)} = ${num(r.eva! / 100, 1)}億円`,
    assumptions: [`税率${num(t * 100, 1)}%`, "投下資本は期首と期末の平均"], nexts: [{ label: "目標から逆算する", page: "genie", patch: { sim: "wacc", goal: "spread" } }, toCapital],
    sql: segSql(name), expect: [{ label: "NOPAT（億円）", row: 0, col: 2, value: r.nopat / 100, tol: 0.01 }, { label: "必要な利益（億円）", row: 0, col: 4, value: r.required! / 100, tol: 0.01 }, { label: "経済利益（億円）", row: 0, col: 5, value: r.eva! / 100, tol: 0.01 }], sources: segmentSources(s.capital),
  };
}

const p2 = (x: number) => `${num(x * 100, 2)}%`;
const fixed = (demo: boolean, seg: View["seg"]): string => `対象の事業、期間、評価通貨、基準日を固定${!demo && seg === "all" ? "（連結のWACCは2事業の加重平均なので、自動車事業で計算する）" : ""}`;
/** WACC を下げる。負債コストを同じ幅だけ下げるのとは別の質問 */
function wacc50({ s, v }: Ctx): Draft {
  const b = baseOf(s, v), r = evaluate(b), n = need(b, v.bp), short = Math.max(0, -r.spread);
  return {
    q: `WACCを${num(v.bp)}bp下げるには？`, scope: `${b.name}／${b.basis}／円`,
    lead: n.kd === null ? "負債が無いため、金利では下げられません。" : `借入金利だけなら${num(n.kd)}bpの低下が必要で、${p2(b.kd)}が${p2(n.kdAfter!)}になります。${n.belowFloor ? `${b.floorNote}${p2(b.floor)}を下回るため、金利だけでは届きません。` : ""}`,
    steps: [fixed(b.demo, v.seg), "WACCを負債と株主資本の寄与に分ける", `不足${num(v.bp)}bpを、それぞれの重みで割り戻す`, "下限の金利と比べる"],
    table: { caption: "他の条件を固定したときの、単独で必要な変化", columns: ["動かす条件", "いま", "必要な変化", "変化後"], rows: [["借入金利（Kd）", p2(b.kd), n.kd === null ? "効かない" : `−${num(n.kd, 1)}bp`, n.kdAfter === null ? "—" : p2(n.kdAfter)], ["株主資本コスト（Ke）", p2(b.ke), n.ke === null ? "効かない" : `−${num(n.ke, 1)}bp`, n.keAfter === null ? "—" : p2(n.keAfter)]] },
    gaps: [short > 0 ? `${num(v.bp)}bp下げても、ROICとの差は${signed(r.spread + v.bp)}bpです。利益の改善なしには埋まりません。` : `いまの差は${signed(r.spread)}bpで、${num(v.bp)}bp下げると${signed(r.spread + v.bp)}bpに広がります。`, "金利がどこまで下がるかを裏付ける見積はありません。"],
    calc: `Kd: ${num(v.bp)} ÷ [${num(b.w, 4)} × (1 − ${num(b.t, 4)})] = ${n.kd === null ? "—" : num(n.kd, 2)}bp\nKe: ${num(v.bp)} ÷ (1 − ${num(b.w, 4)}) = ${n.ke === null ? "—" : num(n.ke, 2)}bp`, assumptions: [`負債の割合 ${num(b.w * 100, 1)}%（固定）`, `税率 ${num(b.t * 100, 1)}%`, "利益と投下資本は変わらない"],
    nexts: [{ label: "施策に置き換えて比べる", page: "genie", patch: { sim: "wacc", goal: "wacc", target: v.bp } }, ...(b.demo ? [] : [toCapital])], sources: b.demo ? [] : [waccSource(s.capital)],
  };
}
function kd50({ s, v }: Ctx): Draft {
  const b = baseOf(s, v), before = evaluate(b), after = evaluate(apply(b, { kd: v.bp })), due = s.funding.liquidity.auto_maturity_fy2026, auto = !b.demo && v.seg !== "fin";
  return {
    q: `借入金利が${num(v.bp)}bp下がると？`, scope: `${b.name}／${b.basis}／円`, lead: `WACCは${num((before.wacc - after.wacc) * 1e4, 1)}bp下がり、${p2(before.wacc)}から${p2(after.wacc)}になります。`,
    steps: [fixed(b.demo, v.seg), `Kdを${num(v.bp)}bp下げてWACCを計算し直す`, "経済利益の変化を計算（利払いの節約額は足さない）"],
    table: { caption: "金利が下がる前と後", columns: ["項目", "前", "後"], rows: [["借入金利（Kd、税引前）", p2(b.kd), p2(b.kd - v.bp / 1e4)], ["WACC", p2(before.wacc), p2(after.wacc)], ["ROICとの差", `${signed(before.spread)}bp`, `${signed(after.spread)}bp`], ["経済利益（億円）", num(before.eva / 100), num(after.eva / 100)]] },
    gaps: ["Kdは、新しく借りるときの金利です。既存の借入の利払いがすぐ減るわけではありません。", ...(auto ? [`2026年度に返済を迎える自動車事業の債務は約${num(due)}億円です。全額を${num(v.bp)}bp低い金利で借り換えても、利払いの減少は年約${num((due * v.bp) / 1e4, 1)}億円（税引前）です。`] : []), "契約別の金利、手数料、違約金は未開示です。"],
    calc: `WACCの低下 = ${num(b.w, 4)} × (1 − ${num(b.t, 4)}) × ${num(v.bp)} = ${num((before.wacc - after.wacc) * 1e4, 2)}bp`, assumptions: [`負債の割合 ${num(b.w * 100, 1)}%（固定）`, `税率 ${num(b.t * 100, 1)}%`],
    nexts: [{ label: "施策に置き換えて比べる", page: "genie", patch: { sim: "wacc", kd: v.bp } }, ...(b.demo ? [] : [{ label: "社債と借入の明細を見る", page: "bi" as Page, patch: { tab: "funding" as const } }])],
    sources: b.demo ? [] : [waccSource(s.capital), ...(auto ? [{ title: "2026年度の債務償還", doc: "有価証券報告書 2026年3月期（S100YH2B）", loc: "資本の財源及び資金の流動性についての分析", period: "2026年度", unit: "億円", kind: "会社説明" as const }] : [])],
  };
}

function refi({ s }: Ctx): Draft {
  const f = s.funding, b = f.bonds, m = f.maturity, q = f.liquidity, live = b.rows.filter((r) => r.closing > 0), o = (x: number) => num(x / 100);
  return {
    q: "借換見積を頼む前に、確認できることは？", scope: "2026年3月末／連結", lead: `1年以内に${o(m.total[0])}億円が返済期限を迎えますが、大半は販売金融の借入です。自動車事業の2026年度の償還は約${num(q.auto_maturity_fy2026)}億円です。`,
    steps: ["返済予定額を年限別に合計", "社債の明細から、残高のある銘柄を抽出", "契約別の条件を探す → 未開示"],
    table: { caption: "残高のある社債（2026年3月末）", columns: ["発行者・銘柄", "残高（億円）", "うち1年以内", "利率", "償還期限"], rows: live.map((r) => [`${r.issuer} ${r.name}`, o(r.closing), o(r.within_1y), r.rate_low === r.rate_high ? `${num(r.rate_low, 2)}%` : `${num(r.rate_low, 2)}〜${num(r.rate_high, 2)}%`, r.maturity]) },
    gaps: ["契約ごとの金利、返済順位、手数料、違約金、固定・変動の別は未開示です。", "見積が無いため、「WACCが下がる」とはまだ言えません。"],
    missing: [{ table: "fact_funding（調達契約）", keys: "債務者 × 契約 × 見積時点", use: "残高、年限、参照金利、上乗せ金利、保証、手数料、違約金" }, { table: "調達見積", keys: "金融機関 × 通貨 × 年限 × 見積日", use: "提示条件、有効期限、担保と財務制限条項" }],
    nexts: [{ label: "財務・調達のページで見る", page: "bi", patch: { tab: "funding" } }, { label: "金利が下がった場合を試算する", page: "genie", patch: { ask: "kd50" } }],
    sql: "SELECT bucket, sum(value) / 100 AS oku\nFROM debt_maturity\nGROUP BY bucket\nORDER BY bucket = '1年以内' DESC, bucket;", expect: [{ label: "1年以内の返済予定（億円）", row: 0, col: 1, value: m.total[0] / 100, tol: 0.01 }],
    sources: [{ title: "社債明細表", doc: f.source, loc: "連結附属明細表「社債明細表」", period: "2026年3月31日時点", unit: "百万円", kind: "実績" }, { title: "年限別の返済予定額", doc: f.source, loc: m.source, period: "2026年3月31日時点", unit: "百万円", kind: "実績" }],
  };
}

function shift({ s, v }: Ctx): Draft {
  const c = s.cockpit, q = "米国へ生産を移すべき？", g = (rows: typeof c.exports, n: string) => volume(rows, n, v.fy, v.period);
  const p = g(c.production, "米国"), e = g(c.exports, US), m = g(c.market_sales, "米国");
  if (!p || !e || !m) return none(q, "この期間の生産と輸出の台数");
  return {
    q, scope: `${periodName(v.fy, v.period)}／米国`, lead: "判断できません。工場の余力と追加投資が未確認です。", steps: ["米国の生産、日本からの輸出、米国の売上台数を取得", "工場の余力と投資額を探す → 該当なし"],
    facts: [{ label: "米国の生産台数", value: `${num(p.units)}台`, kind: "実績" }, { label: `日本から${destName(US)}への輸出`, value: `${num(e.units)}台`, kind: "実績" }, { label: "米国（グアムを含む）の連結売上台数", value: `${num(m.units)}台`, kind: "実績" }],
    gaps: ["生産と売上の差を、輸入台数とみなすことはできません。"], missing: [{ table: "生産能力", keys: "工場 × ライン × 月", use: "稼働率、余力、追加投資、移行費用" }], nexts: [toUs],
    sql: `SELECT measure, market, units\nFROM market_volumes\nWHERE market = '米国' AND fiscal_year = ${v.fy} AND ${per(v)}\nORDER BY measure DESC;`, expect: [{ label: "米国の生産台数", row: 0, col: 2, value: p.units, tol: 0 }, { label: "米国の連結売上台数", row: 1, col: 2, value: m.units, tol: 0 }],
    sources: [{ title: "米国の生産・輸出・売上台数", doc: `${SHEET_DOC}（${c.docs.sheet}）`, loc: `Global Production Volume ${p.cell}\nNML Export Volume ${e.cell}\nConsolidated Sales Volume ${m.cell}`, period: periodName(v.fy, v.period), unit: "台", kind: "実績" }],
  };
}
const equipment = (): Draft => ({
  q: "停止した設備に、どの注文が紐づく？", scope: "工場・受注", lead: "未接続です。設備と受注を結ぶ社内データが無いため、照合できません。停止や遅延が0件という意味ではありません。",
  steps: ["設備ID → 製造指図 → ロット → 受注明細 → 納期 → 代替ライン の順に照合する（未実行）"],
  gaps: ["接続後も、遅延と失注は分けて数えます。設備の停止が遅延の原因かどうかは、証拠が無ければ仮説として扱います。"],
  missing: [{ table: "設備の停止記録", keys: "設備ID × 開始・終了時刻", use: "停止時間、停止理由" }, { table: "製造指図とロット", keys: "製造指図 × 工程 × ロット", use: "工程別の歩留まり、遅延数量" }, { table: "受注明細", keys: "受注番号 × 明細", use: "納期、限界利益、違約金" }, { table: "代替ラインと物流", keys: "工場 × 車種", use: "振替えの可否、増える物流費" }],
});

const BUILD: Record<AskId, (c: Ctx) => Draft> = { black, wacc50, kd50, refi, tariffRoute, change, margin, breakeven, breakdown, tariff, exportOut, exportIn, roic, shift, equipment };
export const DEMO_SCOPE = "モデル企業（架空）／1年間";
/** 架空デモの値だけで答えられる質問 */
export const DEMO_ASKS: AskId[] = ["black", "wacc50", "kd50"];

/** 登録済みの回答を組み立てる */
export function build(c: Ctx): Answer {
  const { s, v } = c, demo = v.data === "demo";
  const d: Draft = demo && !DEMO_ASKS.includes(v.ask) ? { q: BUILD[v.ask]({ s, v: { ...v, data: "public" } }).q, lead: "架空デモには、この質問に使うデータがありません。", steps: ["架空デモの値を探す → 該当なし"], nexts: [{ label: "公開実績に切り替える", page: "genie", patch: { data: "public" } }] } : BUILD[v.ask](c);
  const scope = demo ? DEMO_SCOPE : `日産自動車／${d.scope ?? `${periodName(v.fy, v.period)}／所在地別／${v.region}`}`, version = demo ? "架空デモ" : s.version;
  return { facts: [], gaps: [], nexts: [], assumptions: [], sources: [], ...d, ask: v.ask, scope, version, id: resultId(d.q, scope, version, FORMULA_VERSION, v.unit) };
}
export const question = (s: Summary, v: View, ask: AskId, region: Region = v.region): string => BUILD[ask]({ s, v: { ...v, ask, region } }).q;

/** いまの質問に続けて聞くことの多い質問 */
const FOLLOW: Record<AskId, AskId[]> = {
  black: ["wacc50", "roic", "kd50"], wacc50: ["kd50", "refi", "black"], kd50: ["refi", "wacc50", "black"], refi: ["kd50", "wacc50", "black"], tariffRoute: ["exportOut", "exportIn", "tariff"], change: ["breakeven", "breakdown", "tariff"], margin: ["breakdown", "change", "roic"],
  breakeven: ["breakdown", "change", "roic"], breakdown: ["tariff", "breakeven", "change"], tariff: ["tariffRoute", "exportOut", "breakdown"], exportOut: ["exportIn", "tariffRoute", "shift"], exportIn: ["exportOut", "shift", "tariffRoute"], roic: ["black", "breakeven", "change"], shift: ["exportOut", "equipment", "tariffRoute"], equipment: ["shift", "change", "black"],
};
export const suggestions = (v: View): AskId[] => (v.data === "demo" ? DEMO_ASKS.filter((a) => a !== v.ask) : FOLLOW[v.ask]);

export type Candidate = { ask: AskId; region: Region; bp?: number };
const RULES: [AskId, RegExp][] = [
  ["equipment", /設備|停止|受注|注文|納期|歩留/], ["black", /黒字化?.*(スプレッド|roic|wacc|資本コスト)|(スプレッド|資本コスト).*黒字|経済利益/], ["wacc50", /wacc|資本コスト/], ["refi", /借り?換え?|見積|社債|満期|返済/], ["kd50", /kd|負債コスト|金利|調達コスト/],
  ["roic", /roic|投下資本|資本効率/], ["shift", /移管|生産を移|現地生産/], ["tariff", /関税/], ["breakeven", /黒字化|損益ゼロ|損益分岐|削減率|費用削減/], ["margin", /利益率|マージン/], ["breakdown", /内訳|要因|理由|原因|なぜ/], ["change", /赤字|黒字|利益|増益|減益|損益|業績/],
];

/** 自由文を登録済みの質問に対応づける。国の向きが逆の質問、WACC と金利の質問は、別の質問として扱う */
export function match(text: string, current: Region): Candidate[] {
  const t = text.normalize("NFKC").toLowerCase().replace(/アメリカ|\bus\b/g, "米国"), out: AskId[] = [];
  const dir = t.match(/(日本|米国)(?:から|→|->|発|より)[^日米]*(日本|米国)/);
  if (dir && dir[1] !== dir[2]) { if (/関税/.test(t) && dir[1] === "日本") out.push("tariffRoute"); out.push(dir[1] === "日本" ? "exportOut" : "exportIn"); }
  else if (/輸出|商流/.test(t)) out.push("exportOut");
  if (/輸入/.test(t) && !dir) out.push("exportIn");
  for (const [id, re] of RULES) if (re.test(t)) out.push(id);
  const rest = dir ? t.replace(dir[0], "") : t, region = REGIONS.find((r) => rest.includes(r)) ?? current, m = t.match(/(\d+(?:\.\d+)?)\s*(bp|ベーシス|%|ポイント|pt)/);
  const width = m ? Number(m[1]) * (/bp|ベーシス/.test(m[2]) ? 1 : 100) : undefined;
  return [...new Set(out)].slice(0, 3).map((ask) => ({ ask, region, ...((ask === "wacc50" || ask === "kd50") && width && width <= 1000 ? { bp: width } : {}) }));
}
