import type { Evidence } from "../charts/Figure";
import { lines, lineSource, periodName, regionRow, SHEET_DOC, type SourceRef, volume } from "./cockpit";
import type { Measure, Summary } from "./data";
import { num, pct, signed, signedPct } from "./format";
import type { AskId, Cat, Page, Region, View } from "./view";

export type Event = {
  id: string; cat: Cat; kind: Evidence; published: string; happened: string; period: string; org: string;
  /** 営業利益への影響か増減額（億円）。未算定は null で、要調査の欄に並ぶ */
  amount: number | null; amountNote: string; certainty: string;
  head: string; conclusion: string; what: string[]; impact: [string, string][]; sources: SourceRef[];
  question: string; ask: { ask: AskId; region?: Region }; link?: { label: string; page: Page; patch: Partial<View> };
};
export type Unconnected = { cat: Cat; what: string; tables: [string, string][] };

const FY = "2026年3月期 通期", US = "North America/U.S.";
/** 影響は、営業利益 → NOPAT → 運転資本 → 調達条件 の順。確認できた金額だけを書く */
const impact = (op: string, rest: Partial<Record<"nopat" | "wc" | "fund", string>> = {}): [string, string][] => [["営業利益", op], ["NOPAT", rest.nopat ?? "未算定"], ["運転資本", rest.wc ?? "未確認"], ["調達条件", rest.fund ?? "未確認"]];
const deck = (loc: string, title: string, note?: string, period = FY): SourceRef => ({ title, doc: "日産「2025年度決算報告」資料", loc, period, unit: "億円", kind: "会社説明", note });
const qa = (loc: string, title: string, note?: string): SourceRef => ({ title, doc: "2025年度決算 アナリスト向け説明会 質疑応答", loc, period: "2026年5月13日開催", unit: "—", kind: "会社説明", note });

/** 直近の月と前年同月、年度の累計 */
export function latest(s: Summary, measure: Measure, region = "Total") {
  const m = s.monthly, r = m.rows.find((x) => x.measure === measure && x.region === region)!, i = m.months.length - 1, month = Number(m.months[i].slice(5)), n = ((month + 8) % 12) + 1;
  const sum = (end: number) => r.latest.slice(end - n + 1, end + 1).reduce((a, b) => a + b, 0);
  return { month: m.months[i], cur: r.latest[i], prev: r.latest[i - 12], ytd: sum(i), ytdPrev: sum(i - 12), months: n };
}
const ym = (m: string) => `${m.slice(0, 4)}年${Number(m.slice(5))}月`;

export function events(s: Summary): Event[] {
  const c = s.cockpit, tariff = s.waterfall.fy2025.drivers.find((d) => d.name === "関税")!.value, h1 = s.facts.fy2026_h1, p = s.plan, [feb, apr] = p.forecast_fy2025.revisions, q = s.funding.liquidity;
  const all = lines(c, { basis: "location", fy: 2025, period: "FY" })!, jp = all.find((r) => r.name === "日本")!, eu = all.find((r) => r.name === "欧州")!, euRow = regionRow(c, "欧州", 2025, "FY")!;
  const us = volume(c.exports, US, 2025, "FY")!, usPrev = volume(c.exports, US, 2024, "FY")!, sales = latest(s, "sales"), china = latest(s, "sales", "China"), prod = latest(s, "production"), mx = latest(s, "production", "Mexico"), am = latest(s, "production", "US");
  const region = (r: typeof jp): SourceRef => lineSource(c, { fy: 2025, period: "FY", basis: "location" } as View, [r]);
  const monthly = (what: string): SourceRef => ({ title: what, doc: "日産「販売・生産・輸出実績」月次", loc: `Nissan_Sales_${sales.month.replace("-", "")}.xlsx`, period: `${ym(sales.month)}、前年同月`, unit: "台", kind: "実績", url: "https://www.nissan-global.com/JP/IR/PERFORMANCE/RESULT/" });
  const exportSrc: SourceRef = { title: "日本からの輸出台数（米国向け）", doc: `${SHEET_DOC}（${c.docs.sheet}）`, loc: `NML Export Volume 当期 ${us.cell}、前期 ${usPrev.cell}`, period: "2026年3月期、2025年3月期", unit: "台", kind: "実績" };
  const drop = (a: number, b: number) => signedPct(a / b - 1, 1);
  const out: Event[] = [
    {
      id: "tariff", cat: "management", kind: "会社説明", published: "2026-05-13", happened: "2025年4月〜", period: FY, org: "連結", amount: tariff, amountNote: "営業利益への影響（前期比の要因）", certainty: "会社の説明値。商流別の内訳は未開示",
      head: `米国関税が連結営業利益を${num(-tariff)}億円押し下げ`, conclusion: `米国関税の影響は、通期の連結営業利益に${num(tariff)}億円です。商流別の負担額は確認できません。`,
      what: [`会社は、前期比の減益要因として関税を${num(tariff)}億円と説明しました。`, `日本から米国への輸出台数は${num(us.units)}台で、前期は${num(usPrev.units)}台でした。`, "この2つは別々の事実です。輸出の減少が関税によるものかどうかは、この数字からは分かりません。"],
      impact: impact(`${num(tariff)}億円（会社説明）`), sources: [deck("5ページ「営業利益増減分析」", "関税の影響額"), exportSrc],
      question: "FY2025の関税影響のうち日本→米国に帰属可能な額と、追加で必要な情報を示して", ask: { ask: "tariffRoute" }, link: { label: "台数への影響の推定を見る", page: "bi", patch: { tab: "causal" } },
    },
    {
      id: "h1", cat: "management", kind: "実績", published: "2026-11-11", happened: "2026年4月〜9月", period: "2027年3月期 上期", org: "連結", amount: h1.operating_profit - h1.prior.operating_profit, amountNote: "営業利益の前年同期差", certainty: "決算短信の確定値",
      head: `上期の連結営業利益は${num(h1.operating_profit, 1)}億円で、黒字に転じた`, conclusion: `前年同期の${num(h1.prior.operating_profit, 1)}億円の損失から黒字に転じました。通期予想${num(h1.forecast.operating_profit)}億円に対する進捗率は${pct(h1.operating_profit / h1.forecast.operating_profit, 1)}です。`,
      what: [`売上高は${num(h1.net_sales)}億円で、前年同期は${num(h1.prior.net_sales)}億円でした。`, `親会社株主に帰属する純損益は${num(h1.net_income)}億円の損失です。`, "会社は通期の営業利益の予想を変えていません。"],
      impact: impact(`前年同期差 ${signed(h1.operating_profit - h1.prior.operating_profit, 1)}億円`), sources: [{ title: "2027年3月期 上期の連結業績", doc: h1.source, loc: "1ページ「連結業績」", period: "2026年4月〜9月", unit: "百万円", kind: "実績", note: "同じ期間の計画は公表されていないため、達成率は計算できない" }],
      question: "営業黒字化とスプレッドの黒字化は同じか", ask: { ask: "black" }, link: { label: "コックピットで上期を見る", page: "cockpit", patch: { fy: 2026, seg: "all" } },
    },
    {
      id: "revision", cat: "management", kind: "会社予想", published: apr.published, happened: apr.published.replaceAll("-", "."), period: FY, org: "連結", amount: apr.operating_profit - feb.operating_profit, amountNote: "営業利益の予想の修正額", certainty: "会社予想。その後、実績が確定",
      head: `通期の営業利益の予想を、${num(feb.operating_profit)}億円から${num(apr.operating_profit)}億円に引き上げ`, conclusion: "引き上げの主な理由は、米国の排出規制に関する引当金の取り崩しで、一度きりの利益です。",
      what: [`${apr.reason}しました。`, `実績は${num(s.waterfall.fy2025.end.value)}億円で、最終予想を${num(c.consolidated.find((r) => r.fy === 2025 && r.period === "FY")!.op / 100 - apr.operating_profit, 1)}億円上回りました。`],
      impact: impact(`予想の修正 ${signed(apr.operating_profit - feb.operating_profit)}億円`), sources: p.forecast_fy2025.revisions.map((r) => ({ title: `会社予想（${r.label}）`, doc: r.source, loc: "通期の業績見通しの表", period: FY, unit: "億円", kind: "会社予想" as const, url: r.url, note: p.forecast_fy2025.note })),
      question: "営業黒字化とスプレッドの黒字化は同じか", ask: { ask: "black" }, link: { label: "一過性を除いた利益を見る", page: "bi", patch: { tab: "perf" } },
    },
    {
      id: "refund", cat: "management", kind: "会社説明", published: "2026-05-13", happened: "未確定", period: "2027年3月期以降", org: "連結", amount: null, amountNote: "金額は示されていない", certainty: "可能性の説明で、決まったものではない",
      head: "米国の司法判断によっては、関税の還付を受ける可能性", conclusion: "収益とキャッシュフローが改善する可能性がありますが、金額と時期は示されていません。", what: ["会社は、質疑応答で還付の可能性に触れました。"], impact: impact("未算定"), sources: [qa("回答1（1ページ）、回答6（3ページ）", "関税の還付")],
      question: "FY2025の関税影響のうち日本→米国に帰属可能な額と、追加で必要な情報を示して", ask: { ask: "tariffRoute" },
    },
    {
      id: "rating", cat: "management", kind: "実績", published: "2026-06", happened: "2026年5月末時点", period: "2026年5月末", org: "日産自動車", amount: null, amountNote: "利払いへの影響は未算定", certainty: "有価証券報告書の記載",
      head: "海外3社の格付けは投機的等級", conclusion: "格付けは資金調達の金利に影響しますが、影響額は開示されていません。", what: [`${Object.entries(s.funding.ratings.values).map(([k, x]) => `${k} ${x}`).join("、")}です。`, "社債と借入に、格付けの引き下げで返済を求められる条件は付いていません。"],
      impact: impact("未算定", { fund: `自動車事業の2026年度の償還は約${num(q.auto_maturity_fy2026)}億円、手元資金は${num(q.auto_cash)}億円` }), sources: [{ title: "長期信用無担保格付", doc: s.funding.source, loc: "資本の財源及び資金の流動性についての分析", period: "2026年5月末", unit: "—", kind: "実績" }],
      question: "借換見積を頼む前に、確認できることは", ask: { ask: "refi" }, link: { label: "社債と借入の明細を見る", page: "bi", patch: { tab: "funding" } },
    },
    {
      id: "japan", cat: "sales", kind: "計算", published: "2026-05-13", happened: "2025年4月〜2026年3月", period: FY, org: "日本（所在地別）", amount: jp.delta / 100, amountNote: "営業利益の前期差", certainty: "金額は実績。要因は未開示",
      head: `日本の営業利益が${num(-jp.delta / 100, 1)}億円減少`, conclusion: `日本の営業利益は${num(jp.prev / 100, 1)}億円から${num(jp.cur / 100, 1)}億円に減りました。減益幅は5地域で最大です。`, what: ["所在地別の営業利益には、海外子会社との内部取引が含まれます。", "会社は、所在地別の増減要因を開示していません。"], impact: impact(`前期差 ${signed(jp.delta / 100, 1)}億円`), sources: [region(jp)],
      question: "日本の減益の内訳は", ask: { ask: "breakdown", region: "日本" }, link: { label: "5地域を比べる", page: "cockpit", patch: { sub: "delta", basis: "location", region: "日本" } },
    },
    {
      id: "europe", cat: "sales", kind: "計算", published: "2026-05-13", happened: "2025年4月〜2026年3月", period: FY, org: "欧州（所在地別）", amount: eu.cur / 100, amountNote: "営業損失", certainty: "金額は実績。費目別の内訳は未開示",
      head: `欧州は${num(-eu.cur / 100, 1)}億円の営業赤字。赤字幅は${num(eu.delta / 100, 1)}億円縮小`, conclusion: `前期の${num(-eu.prev / 100, 1)}億円の赤字から縮小しましたが、黒字には戻っていません。`, what: [`売上高（内部取引を含む）は${num(euRow.sales / 100)}億円です。`], impact: impact(`営業損失 ${num(-eu.cur / 100, 1)}億円`), sources: [region(eu)],
      question: "欧州の黒字化に必要な費用削減率は", ask: { ask: "breakeven", region: "欧州" }, link: { label: "費用削減を試算する", page: "cockpit", patch: { sim: "cost", region: "欧州" } },
    },
    {
      id: "middle-east", cat: "sales", kind: "会社予想", published: "2026-05-13", happened: "2026年度 上期", period: "2027年3月期 上期", org: "中東向け", amount: -150, amountNote: "会社予想に織り込み済みの影響", certainty: "会社の見込み。約の値", head: "中東情勢の影響を約150億円、通期予想に織り込み", conclusion: "会社は、上期に約1万9,000台、150億円程度の影響を予想に入れています。追加の減益を意味しません。",
      what: ["会社は、代替ルートでの輸送と、中東向け車両の他地域への振替えを進めると説明しました。"], impact: impact("約−150億円（予想に織り込み済み）"), sources: [qa("回答1（1ページ）", "中東情勢の影響", "会社の表現は「150億円程度」")], question: "日本から米国への輸出は", ask: { ask: "exportOut" }, link: { label: "仕向国別の輸出を見る", page: "bi", patch: { tab: "flows", dest: "Middle East/Others" } },
    },
    {
      id: "export-us", cat: "sales", kind: "実績", published: c.sheet_date, happened: "2025年4月〜2026年3月", period: FY, org: "日本 → 米国", amount: null, amountNote: "金額への影響は未算定", certainty: "台数は実績",
      head: `日本から米国への輸出が${pct(1 - us.units / usPrev.units, 1)}減少`, conclusion: `${num(usPrev.units)}台から${num(us.units)}台に減りました。利益への影響は開示されていません。`, what: ["2025年4月に25%の追加関税が始まり、同年9月に15%へ下がりました。", "輸出は、関税が始まる前から減る傾向にありました。"], impact: impact("未算定"), sources: [exportSrc], question: "日本から米国への輸出は", ask: { ask: "exportOut" }, link: { label: "商流を見る", page: "bi", patch: { tab: "flows", dest: US } },
    },
    {
      id: "sales-latest", cat: "sales", kind: "実績", published: "2026-12", happened: ym(sales.month), period: ym(sales.month), org: "世界計", amount: null, amountNote: "金額への影響は未算定", certainty: "月次の公表値。後の月に改定されることがある",
      head: `${ym(sales.month)}の世界販売は、前年同月比${drop(sales.cur, sales.prev)}`, conclusion: `${num(sales.cur)}台で、前年同月は${num(sales.prev)}台でした。減少の大半は中国です。`, what: [`中国は${num(china.cur)}台で、前年同月比${drop(china.cur, china.prev)}でした。`, `4月からの累計は${num(sales.ytd)}台で、前年同期比${drop(sales.ytd, sales.ytdPrev)}です。`, "中国の販売の大半は持分法の合弁会社によるもので、連結の売上高には入りません。"], impact: impact("未算定"), sources: [monthly("世界販売台数")], question: "日本から米国への輸出は", ask: { ask: "exportOut" }, link: { label: "月次の推移を見る", page: "cockpit", patch: { sub: "monthly" } },
    },
    {
      id: "plants", cat: "production", kind: "会社説明", published: "2026-05-13", happened: "2025年5月〜", period: "2027年度まで", org: "生産拠点", amount: null, amountNote: "拠点別の費用と効果は未開示", certainty: "会社の計画",
      head: "7つの生産拠点の統廃合を発表し、2026年度中に6拠点を実行へ", conclusion: "車両の生産工場を17から10に減らす計画です。拠点別の費用と効果は開示されていません。", what: ["会社は、6拠点の統廃合で稼働率が80%に上がる見込みだと説明しました。", "残る追浜工場は、2027年度に統廃合する予定です。"], impact: impact("未算定"), sources: [deck("14ページ「生産の再編」", "生産拠点の統廃合"), qa("回答3（1ページ）", "稼働率の見込み")], question: "米国へ生産を移すべきか", ask: { ask: "shift" },
    },
    {
      id: "production-latest", cat: "production", kind: "実績", published: "2026-12", happened: ym(prod.month), period: `${ym(prod.month)}、4月からの累計`, org: "世界計", amount: null, amountNote: "金額への影響は未算定", certainty: "月次の公表値。後の月に改定されることがある",
      head: `${ym(prod.month)}の世界生産は、前年同月比${drop(prod.cur, prod.prev)}`, conclusion: `${num(prod.cur)}台で、前年同月は${num(prod.prev)}台でした。`, what: [`4月からの累計では、米国が前年同期比${drop(am.ytd, am.ytdPrev)}、メキシコが${drop(mx.ytd, mx.ytdPrev)}です。`, "米国の増加とメキシコの減少が、生産の移管によるものかどうかは確認できません。"], impact: impact("未算定"), sources: [monthly("世界生産台数")], question: "米国へ生産を移すべきか", ask: { ask: "shift" }, link: { label: "月次の推移を見る", page: "cockpit", patch: { sub: "monthly" } },
    },
  ];
  // 影響額の大きい順、同じなら新しい順。未算定は要調査として後ろに置く
  return out.sort((a, b) => Number(a.amount === null) - Number(b.amount === null) || Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0) || b.published.localeCompare(a.published));
}

export const UNCONNECTED: Unconnected[] = [
  { cat: "management", what: "決裁待ちと期限切れの案件", tables: [["議案と決裁の記録", "議案ID、決裁者、期限、状態"]] },
  { cat: "sales", what: "受注と販売店の在庫", tables: [["受注明細", "受注番号、車種、仕向地、納期"], ["販売店の在庫", "店舗、車種、在庫日数"]] },
  { cat: "production", what: "設備の停止と生産の遅れ", tables: [["設備の停止記録", "設備ID、開始・終了時刻、理由"], ["製造指図とロット", "製造指図、工程、歩留まり"]] },
  { cat: "customer", what: "顧客別の受注、解約、苦情", tables: [["顧客", "顧客ID、区分、国"], ["受注明細", "受注番号、顧客ID、車種、金額、納期"], ["問い合わせと苦情", "受付日、顧客ID、内容、対応状況"]] },
];
export const monthName = ym;
export { periodName };
