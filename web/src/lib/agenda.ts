import type { Evidence } from "../charts/Figure";
import { costCut, HIST_DOC, periodName, prevName, regionRow, type SourceRef } from "./cockpit";
import type { Summary } from "./data";
import { num, rateText, signed } from "./format";
import type { Answer } from "./genie";
import { DEMO_SCOPE, resultId } from "./genie";
import { type Priority, prioritySource } from "./status";
import type { Region } from "./view";
import { type Base, FORMULA_VERSION, gapOf, type Inputs, need, type Scenario } from "./wacc";

/** 数値は追加した時点の値を持ち、以後は書き換えない */
export type AgendaRow = { key: string; label: string; value: number; unit: "百万円" | "%" | "bp"; kind: Evidence; source: string };
export const FIELDS = [
  ["title", "件名"], ["decision", "決裁を求める事項"], ["current", "現状と目標"], ["action", "推奨する行動"], ["alternative", "代替案（現状維持を含む）"], ["effect", "効果"], ["cost", "費用"],
  ["risk", "リスクと対応"], ["missing", "未確認事項"], ["owner", "担当候補"], ["due", "期限"], ["decided", "実際の決定事項"],
] as const;
export type Field = (typeof FIELDS)[number][0];
type Text = Record<Field, string>;
export type AgendaItem = {
  id: string; version: number; savedAt: string; type: "調査承認案" | "施策承認案"; demo: boolean;
  scope: string; basis: string; dataVersion: string;
  /** 採用した分析。結果IDと、その時点の結論を残す */
  refs: { id: string; q: string; lead: string }[]; rows: AgendaRow[]; sources: SourceRef[];
  /** text は編集できる本文、generated は自動で作った初期文。手で直した項目は、この2つの差で分かる */
  text: Text; generated: Text; exports: { at: string; version: number; format: string }[];
};

const blank: Text = { title: "", decision: "", current: "", action: "", alternative: "", effect: "", cost: "", risk: "", missing: "", owner: "", due: "", decided: "" };
type Seed = { type: AgendaItem["type"]; demo: boolean; scope: string; refs: AgendaItem["refs"]; rows: AgendaRow[]; sources: SourceRef[]; text: Partial<Text> };
function make(s: Summary, d: Seed, now = new Date()): AgendaItem {
  const generated = { ...blank, ...d.text, decided: "" };
  return { id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`, version: 1, savedAt: now.toISOString(), basis: d.demo ? "架空の値" : s.cockpit.basis_date, dataVersion: d.demo ? "架空デモ" : s.version, exports: [], ...d, generated, text: { ...generated } };
}
const oku = (v: number, d = 2) => `${num(Math.abs(v) / 100, d)}億円`, KEEP = "現状維持: 何も変えずに、次の決算まで待つ。";

/** 地域の営業費用の試算から作る。rate が null なら実績だけの議案 */
export type Target = { region: Region; fy: number; period: string; rate: number | null };
export function regionRows(s: Summary, t: Target): AgendaRow[] {
  const a = regionRow(s.cockpit, t.region, t.fy, t.period), b = regionRow(s.cockpit, t.region, t.fy - 1, t.period);
  if (!a || !b) return [];
  const src = (cells: string) => `${HIST_DOC} ${cells}`;
  const rows: AgendaRow[] = [
    { key: "op", label: "営業利益（当期）", value: a.op, unit: "百万円", kind: "実績", source: src(a.cells.split("・")[1]) }, { key: "prev", label: `営業利益（${prevName(t.period)}）`, value: b.op, unit: "百万円", kind: "実績", source: src(b.cells.split("・")[1]) },
    { key: "delta", label: "前年差", value: a.op - b.op, unit: "百万円", kind: "計算", source: `当期 − ${prevName(t.period)}` },
  ];
  if (t.rate === null) return rows;
  const c = costCut(a, t.rate);
  return [...rows,
    { key: "cost", label: "営業費用", value: c.cost, unit: "百万円", kind: "計算", source: `売上高 − 営業利益（${src(a.cells)}）` }, { key: "saved", label: `費用削減額（${rateText(t.rate)}）`, value: c.saved, unit: "百万円", kind: "試算", source: "営業費用 × 削減率" },
    { key: "after", label: "削減後の営業利益", value: c.after, unit: "百万円", kind: "試算", source: "営業利益 + 費用削減額" }, ...(a.op < 0 ? [{ key: "be", label: "損益ゼロに必要な削減率", value: c.breakEven, unit: "%" as const, kind: "試算" as const, source: "営業損失 ÷ 営業費用" }] : []),
  ];
}
export function fromRegion(s: Summary, t: Target): AgendaItem {
  const rows = regionRows(s, t), get = (k: string) => rows.find((r) => r.key === k)?.value ?? 0, scope = `日産自動車／${periodName(t.fy, t.period)}／所在地別／${t.region}`, after = get("after"), loss = get("op") < 0;
  return make(s, {
    type: "調査承認案", demo: false, scope, rows, refs: [{ id: resultId("cost", scope, String(t.rate), s.version), q: t.rate === null ? `${t.region}の業績の変化` : `${t.region}の営業費用を${rateText(t.rate)}減らす試算`, lead: t.rate === null ? `営業利益の前年差は${signed(get("delta") / 100, 2)}億円` : `営業利益は${num(after / 100, 2)}億円になる` }],
    sources: [{ title: "所在地別の売上高と営業利益", doc: `${HIST_DOC}（${s.cockpit.docs.hist}）`, loc: regionRow(s.cockpit, t.region, t.fy, t.period)?.cells ?? "—", period: periodName(t.fy, t.period), unit: "百万円", kind: "実績" }],
    text: {
      title: `${t.region}の${loss ? "黒字化に向けた" : ""}費用構造の調査`, decision: "費目別の内訳の調査を承認する。費用削減の実行は、内訳と売上への影響を確認してから判断する。", current: `営業${loss ? "損失" : "利益"}は${oku(get("op"))}。${loss ? "目標は損益ゼロ（独自設定）。" : ""}`, action: "営業費用を、原価、販売奨励金、物流費、回避できる固定費に分けた資料を作る。",
      alternative: `${KEEP}\n一律の削減: 費目を特定せずに削減率を決める。売上への影響が分からない。`, effect: t.rate === null ? "" : `売上を固定して営業費用を${rateText(t.rate)}減らすと、${oku(get("saved"))}改善し、${after < -0.5 ? `${oku(after)}の赤字が残る` : Math.abs(after) <= 0.5 ? "損益がゼロになる" : `営業利益は${oku(after)}になる`}（試算）。`, cost: "未算定（一時費用の見積が必要）", risk: "費用の削減が売上を減らす可能性がある。対応: 費目ごとに売上への影響を確認する。", missing: "原価、販売奨励金、物流費、回避できる固定費の内訳（所在地別は未開示）", owner: `${t.region}事業、経理`,
    },
  });
}

/** 優先対応事項から作る。根拠が足りないため、どれも調査の承認に限る */
export const fromPriority = (s: Summary, p: Priority): AgendaItem => make(s, {
  type: "調査承認案", demo: false, scope: "日産自動車／2026年3月期 通期", rows: [], refs: [{ id: resultId("priority", p.id, s.version), q: p.matter, lead: `${p.impact}（${p.impactNote}）` }], sources: [prioritySource(s)],
  text: { title: p.matter, decision: `次の調査を承認する。${p.request}。`, current: `${p.impactNote}: ${p.impact}。`, action: `${p.request}。`, alternative: `${KEEP}\n公開情報だけで判断する: 要因を特定できない。`, effect: "調査だけでは利益は変わらない。次に何を承認できるかが分かる。", cost: "未算定（社内の作業時間）", risk: `${p.why}対応: 資料がそろうまで、金額を約束しない。`, missing: p.why, owner: p.owner },
});

/** Genie の回答から作る */
export const fromAnswer = (s: Summary, a: Answer): AgendaItem => make(s, {
  type: "調査承認案", demo: a.version === "架空デモ", scope: a.scope, rows: [], refs: [{ id: a.id, q: a.q, lead: a.lead }], sources: a.sources,
  text: { title: `「${a.q}」の確認`, decision: "不足している情報の調査を承認する。", current: [a.lead, ...a.facts.map((f) => `${f.label}: ${f.value}（${f.kind}）`)].join("\n"), action: a.missing?.length ? `次の資料を集める。${a.missing.map((m) => m.table).join("、")}` : "不足している情報を集める。", alternative: KEEP, effect: "調査だけでは利益は変わらない。", cost: "未算定（社内の作業時間）", risk: a.gaps.join("\n"), missing: [...(a.missing ?? []).map((m) => `${m.table}: ${m.use}`)].join("\n") || a.gaps[0] || "" },
});

export const scenarioName = (r: Scenario, i: Inputs): string => ({
  now: "現状維持", A: `Kdを${num(i.kd)}bp下げる`, B: `Kdを${num(i.kd)}bp、Keを${num(i.ke)}bp下げる`, C: `Kdを${num(i.kd)}bp下げ、NOPATを${num(i.nopat / 100)}億円増やす`, "B-": `Bが${num(i.real * 100)}%しか実現しない`, "C-": `Cが${num(i.real * 100)}%しか実現しない`,
})[r.key]!;
export const goalName = (i: Inputs): string => (i.goal.kind === "wacc" ? `WACCを${num(i.goal.value)}bp下げる` : i.goal.kind === "spread" ? `ROIC − WACCを${signed(i.goal.value)}bpにする` : `経済利益を${num(i.goal.value / 100)}億円にする`);
const pc = (x: number) => `${num(x * 100, 2)}%`;
export const scenarioLine = (r: Scenario): string => `ROIC ${pc(r.result.roic)}、WACC ${pc(r.result.wacc)}、差 ${signed(r.result.spread)}bp、経済利益 ${num(r.result.eva / 100)}億円、不足 ${num(r.left)}bp`;
/** 施策比較から作る。見積が無いため、承認の範囲は調査だけにする */
export function fromScenario(s: Summary, b: Base, i: Inputs, list: Scenario[]): AgendaItem {
  const [now, , , C] = list, gap = gapOf(b, i.goal), n = need(b, gap), scope = b.demo ? DEMO_SCOPE : `日産自動車／${b.name}／${b.basis}`;
  const rows: AgendaRow[] = list.flatMap((r) => [{ key: `${r.key}-wacc`, label: `${r.key === "now" ? "現状" : r.name}のWACC`, value: r.result.wacc * 100, unit: "%" as const, kind: "試算" as const, source: scenarioName(r, i) }, { key: `${r.key}-spread`, label: `${r.key === "now" ? "現状" : r.name}の差`, value: r.result.spread, unit: "bp" as const, kind: "試算" as const, source: "（ROIC − WACC）× 10,000" }]);
  return make(s, {
    type: "調査承認案", demo: b.demo, scope, rows, refs: [{ id: resultId("wacc", scope, JSON.stringify(i), b.demo ? "demo" : s.version, FORMULA_VERSION), q: `施策比較: ${goalName(i)}`, lead: `不足 ${num(gap)}bp` }],
    sources: b.demo ? [] : [{ title: "ROICとWACCの前提", doc: s.funding.source, loc: "セグメント情報、社債明細表ほか（資本効率のページに一覧）", period: b.basis, unit: "百万円、%", kind: "試算" }],
    text: {
      title: `${b.name}の資本効率: ${goalName(i)}ための調査`, decision: "財務に同条件の調達見積の取得を、事業企画に利益改善案の精査を依頼する。今回の承認範囲は調査のみ。", current: `${scenarioLine(now)}（目標: ${goalName(i)}）`,
      action: `財務: 同じ通貨・年限・返済順位・担保で調達見積を取る。\n事業企画: 追加投資を含めて、税引後${num(i.nopat / 100)}億円の改善案を精査する。\n信用スプレッドの見積を取得したあとに、再審議する。`, alternative: list.map((r) => `${r.key === "now" ? "" : `${r.name}: `}${scenarioName(r, i)}。${scenarioLine(r)}`).join("\n"),
      effect: `Cが実現すると、経済利益は${num((C.result.eva - now.result.eva) / 100)}億円増える（試算）。利払いの節約額は、この中に含まれる。`, cost: "未算定（手数料、違約金、追加投資の見積が必要）", risk: `金利だけで目標に届かせるには${n.kd === null ? "—" : num(n.kd)}bpの低下が必要${n.belowFloor ? `で、${b.floorNote}（${pc(b.floor)}）を下回る` : ""}。対応: 事業側の改善額と分けて管理する。`, missing: "調達見積、契約別の手数料と違約金、改善案に必要な投資額", owner: "財務部、事業企画部",
    },
  });
}

export const showValue = (r: Pick<AgendaRow, "key" | "value" | "unit">): string => (r.unit === "%" ? `${num(r.value, 2)}%` : r.unit === "bp" ? `${signed(r.value)}bp` : `${(r.key === "delta" ? signed : num)(r.value / 100, 2)}億円`);
/** 自動で作った文から、手で直した項目 */
export const edited = (it: AgendaItem): Field[] => FIELDS.map(([k]) => k).filter((k) => k !== "decided" && it.text[k] !== it.generated[k]);
/** 出力のたびに版を記録する。前の出力から本文が変わっていれば版を上げる */
export const bodyKey = (it: AgendaItem): string => resultId(...FIELDS.map(([k]) => it.text[k]));
export const update = (it: AgendaItem, k: Field, value: string): AgendaItem => ({ ...it, text: { ...it.text, [k]: value }, version: it.exports.some((e) => e.version === it.version) ? it.version + 1 : it.version });
export const exported = (it: AgendaItem, format: string, now = new Date()): AgendaItem => ({ ...it, exports: [...it.exports, { at: now.toISOString(), version: it.version, format }] });
/** 初期文に戻す。keep に入れた項目は手で直した文を残す。決定事項は常に残す */
export const regenerate = (it: AgendaItem, keep: Field[]): AgendaItem => FIELDS.reduce((a, [k]) => (k === "decided" || keep.includes(k) || a.text[k] === a.generated[k] ? a : update(a, k, a.generated[k])), it);

/** Markdown と PowerPoint は、この同じ内容から作る */
export type Doc = { title: string; type: string; demo: boolean; meta: string; pages: { head: string; blocks: { label: string; text: string }[]; rows?: string[][] }[] };
export function toDoc(it: AgendaItem): Doc {
  const kinds = it.demo ? "仮定（架空の値）" : [...new Set([...it.rows.map((r) => r.kind), ...it.sources.map((r) => r.kind)])].join("・") || "区分なし";
  const t = (k: Field) => it.text[k].trim() || "未設定", b = (k: Field) => ({ label: FIELDS.find(([x]) => x === k)![1], text: k === "decided" && !it.text.decided.trim() ? "（会議後に記入）" : t(k) });
  return {
    title: t("title"), type: it.type, demo: it.demo, meta: `${it.scope.replace(/／円$/, "")}／${kinds}／円／議案 第${it.version}版／データ版 ${it.dataVersion}`,
    pages: [
      { head: "決裁事項と期限", blocks: [b("decision"), b("due"), b("decided")] },
      { head: "現状・目標・差", blocks: [b("current"), b("action"), b("effect")], rows: it.rows.length ? [["項目", "値", "区分"], ...it.rows.map((r) => [r.label, showValue(r), r.kind])] : undefined },
      { head: "代替案と下振れ", blocks: [b("alternative"), b("cost"), b("risk")] },
      { head: "担当・確認事項・出典", blocks: [b("owner"), b("missing"), { label: "採用した分析", text: it.refs.map((r) => `${r.id} ${r.q}`).join("\n") || "なし" }, { label: "出典", text: it.sources.map((r) => `${r.title}: ${r.doc} ${r.loc.split("\n").join("、")}`).join("\n") || (it.demo ? "架空の値のため、出典はありません" : "なし") }] },
    ],
  };
}
export function toMarkdown(it: AgendaItem): string {
  const d = toDoc(it), rows = (r: string[][]) => [r[0], r[0].map(() => "---"), ...r.slice(1)].map((x) => `| ${x.join(" | ")} |`).join("\n");
  return [`# ${d.title}`, `${d.demo ? "**架空デモ**。日産の実績や目標ではありません。\n\n" : ""}${d.type}／${d.meta}`, ...d.pages.map((p, i) => [`## ${i + 1}. ${p.head}`, ...p.blocks.map((b) => `**${b.label}**\n\n${b.text.split("\n").join("  \n")}`), ...(p.rows ? [rows(p.rows)] : [])].join("\n\n")), "公開資料をもとにした個人の分析です。日産自動車株式会社とは関係ありません。"].join("\n\n") + "\n";
}

const KEY = "rapidbase-agenda-v2", OLD = "rapidbase-agenda-v1";
const valid = (x: unknown): x is AgendaItem => { const i = x as AgendaItem; return !!i && typeof i.id === "string" && Array.isArray(i.rows) && Array.isArray(i.refs) && Array.isArray(i.exports) && !!i.text && typeof i.text.decided === "string" && !!i.generated; };
type OldItem = { id: string; savedAt: string; basis: string; region: string; fy: number; period: string; rows: AgendaRow[]; text: Record<string, string> };
/** 前の版の議案。書いた内容を失わないよう、いまの項目に移す */
function migrate(x: OldItem): AgendaItem {
  const t = x.text, text: Text = { ...blank, title: t.conclusion ?? "", decision: t.decision ?? "", alternative: t.alternative ?? "", effect: t.effect ?? "", risk: t.risk ?? "", missing: t.missing ?? "", owner: t.owner ?? "", due: t.due ?? "" };
  return { id: x.id, version: 1, savedAt: x.savedAt, type: "調査承認案", demo: false, scope: `日産自動車／${periodName(x.fy, x.period)}／所在地別／${x.region}`, basis: x.basis, dataVersion: "前の版", refs: [], rows: x.rows, sources: [], text, generated: { ...text }, exports: [] };
}
export function load(storage: Pick<Storage, "getItem">): AgendaItem[] {
  try {
    const now = storage.getItem(KEY), v: unknown = JSON.parse(now ?? storage.getItem(OLD) ?? "[]");
    if (!Array.isArray(v)) return [];
    return now === null ? v.filter((x) => x && typeof x.id === "string" && Array.isArray(x.rows) && x.text).map(migrate) : v.filter(valid);
  } catch { return []; }
}
/** 保存できなければ false（プライベートブラウズなど） */
export function save(storage: Pick<Storage, "setItem">, items: AgendaItem[]): boolean {
  try { storage.setItem(KEY, JSON.stringify(items)); return true; } catch { return false; }
}
