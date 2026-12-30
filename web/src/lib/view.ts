import { useSyncExternalStore } from "react";

/** 画面の条件はすべて URL に持つ。戻るボタンで元の選択に戻れ、条件つきのリンクも作れる。 */
export const MAIN = [["news", "ニュース"], ["cockpit", "経営コックピット"], ["bi", "AI/BI ダッシュボード"], ["genie", "Genie データ分析"], ["agenda", "議案の作成"], ["arch", "アーキテクチャ"]] as const;
export const BI_TABS = [["perf", "業績・予実"], ["variance", "利益増減"], ["capital", "資本効率"], ["flows", "国・商流"], ["funding", "財務・調達"], ["causal", "関税の影響"]] as const;
export const SUBS = [["monthly", "月次実績・計画・速報"], ["delta", "前期比増減"], ["three", "3カ年シナリオ"], ["plan", "実績・計画・中計比較"]] as const;
export const SEGS = [["all", "連結"], ["auto", "自動車"], ["fin", "販売金融"]] as const;
export const DATASETS = [["public", "公開実績"], ["plan", "社内計画（未接続）"], ["demo", "架空デモ"]] as const;
type Keys<T extends readonly (readonly [string, string])[]> = T[number][0];
export type Page = Keys<typeof MAIN> | "legacy";
export type Tab = Keys<typeof BI_TABS>;
export type Sub = Keys<typeof SUBS>;
export type Seg = Keys<typeof SEGS>;
export type Dataset = Keys<typeof DATASETS>;

export const REGIONS = ["日本", "北米", "欧州", "アジア", "その他"] as const;
export type Region = (typeof REGIONS)[number];
export const PERIODS = ["FY", "Q1", "Q2", "Q3", "Q4"] as const;
export type Period = (typeof PERIODS)[number] | "H1";
/** 2026年度は進行中で、公表されているのは上期まで */
export const YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2017] as const;
export const ASKS = ["black", "wacc50", "kd50", "refi", "tariffRoute", "change", "margin", "breakeven", "breakdown", "tariff", "exportOut", "exportIn", "roic", "shift", "equipment"] as const;
export type AskId = (typeof ASKS)[number];
export const CATS = [["management", "経営"], ["sales", "営業"], ["production", "生産"], ["customer", "顧客"]] as const;
export type Cat = Keys<typeof CATS>;
export type Unit = "oku" | "mil";
export type Basis = "location" | "customer" | "market";
/** 前期比増減の区分。事業別か、3種類の地域区分 */
export type Axis = "seg" | Basis;
export type Sort = "delta-desc" | "delta-asc" | "cur-asc" | "cur-desc";
export type Goal = "wacc" | "spread" | "eva";
export type Sim = "" | "wacc" | "cost" | "plan";

export type View = {
  page: Page; data: Dataset; fy: number; period: Period; seg: Seg; unit: Unit; region: Region; basis: Axis; sort: Sort;
  tab: Tab; sub: Sub; panel: "" | "capital"; cat: Cat; ev: string; ask: AskId; bp: number; q: string; mode: "" | "sql"; item: string;
  dest: string; dir: "out" | "in"; rate: number;
  /** 施策比較の入力。null は「データ区分ごとの初期値」 */
  sim: Sim; goal: Goal; target: number | null; kd: number | null; ke: number | null; nopat: number | null; real: number;
};
export const DEFAULT: View = {
  page: "cockpit", data: "public", fy: 2025, period: "FY", seg: "all", unit: "oku", region: "欧州", basis: "seg", sort: "delta-asc",
  tab: "perf", sub: "monthly", panel: "", cat: "management", ev: "", ask: "black", bp: 50, q: "", mode: "", item: "",
  dest: "North America/U.S.", dir: "out", rate: 2, sim: "", goal: "spread", target: null, kd: null, ke: null, nopat: null, real: 50,
};
export const MAX_RATE = 10;

const PAGES: string[] = [...MAIN.map(([k]) => k), "legacy"];
/** 前の版のURL。保存したリンクが切れないよう、いまの場所に読み替える */
const MOVED: Record<string, Partial<View>> = {
  flows: { page: "bi", tab: "flows" }, capital: { page: "bi", tab: "capital" }, overview: { page: "bi", tab: "perf" }, variance: { page: "bi", tab: "variance" }, causal: { page: "bi", tab: "causal" },
  improve: { page: "cockpit", sim: "cost" }, plan: { page: "cockpit", sim: "plan" }, explorer: { page: "genie", mode: "sql" }, quality: { page: "arch" },
};
const OLD_ASK: Record<string, AskId> = { wacc: "wacc50", kd: "kd50" };

const oneOf = <T extends string>(v: string | null, all: readonly string[], fallback: T): T => (v !== null && all.includes(v) ? (v as T) : fallback);
const keys = (t: readonly (readonly [string, string])[]) => t.map(([k]) => k);

/** 不正な値は既定値に置き換える */
export function parse(hash: string): View {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const q = new URLSearchParams(query), moved = MOVED[path] ?? {}, get = (k: string) => q.get(k);
  const number = (k: string, lo: number, hi: number): number | null => { const n = q.has(k) && q.get(k) !== "" ? Number(q.get(k)) : NaN; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const fy = Number(get("fy")), year = (YEARS as readonly number[]).includes(fy) ? fy : DEFAULT.fy, ask = get("ask");
  return {
    page: moved.page ?? oneOf(path, PAGES, DEFAULT.page), data: oneOf(get("data"), keys(DATASETS), DEFAULT.data), fy: year,
    // 四半期の前年同期があるのは 2025年度だけ
    period: year === 2026 ? "H1" : year === 2025 ? oneOf(get("period"), PERIODS, "FY") : "FY",
    seg: oneOf(get("seg"), keys(SEGS), DEFAULT.seg), unit: oneOf(get("unit"), ["oku", "mil"], DEFAULT.unit), region: oneOf(get("region"), REGIONS, DEFAULT.region),
    basis: oneOf(get("basis"), ["seg", "location", "customer", "market"], DEFAULT.basis),
    sort: oneOf(get("sort"), ["delta-desc", "delta-asc", "cur-asc", "cur-desc"], DEFAULT.sort),
    tab: moved.tab ?? oneOf(get("tab"), keys(BI_TABS), DEFAULT.tab), sub: oneOf(get("sub"), keys(SUBS), DEFAULT.sub), panel: oneOf(get("panel"), ["capital"], DEFAULT.panel),
    cat: oneOf(get("cat"), keys(CATS), DEFAULT.cat), ev: get("ev") ?? "", ask: ask && ask in OLD_ASK ? OLD_ASK[ask] : oneOf(ask, ASKS, DEFAULT.ask), bp: number("bp", 1, 1000) ?? DEFAULT.bp,
    q: (get("q") ?? "").slice(0, 300), mode: moved.mode ?? oneOf(get("mode"), ["sql"], DEFAULT.mode), item: get("item") ?? "",
    dest: get("dest") ?? DEFAULT.dest, dir: oneOf(get("dir"), ["out", "in"], DEFAULT.dir), rate: number("rate", 0, MAX_RATE) ?? DEFAULT.rate,
    sim: moved.sim ?? oneOf(get("sim"), ["wacc", "cost", "plan"], DEFAULT.sim), goal: oneOf(get("goal"), ["wacc", "spread", "eva"], DEFAULT.goal),
    target: number("target", -1e5, 1e5), kd: number("kd", 0, 1000), ke: number("ke", 0, 3000), nopat: number("nopat", 0, 1e5), real: number("real", 0, 100) ?? DEFAULT.real,
  };
}

export function format(v: View): string {
  const q = new URLSearchParams();
  for (const k of Object.keys(DEFAULT) as (keyof View)[]) if (k !== "page" && v[k] !== null && v[k] !== DEFAULT[k]) q.set(k, String(v[k]));
  const s = q.toString();
  return `#/${v.page}${s ? `?${s}` : ""}`;
}

const CHANGE = "viewchange";
let current = "", timer: ReturnType<typeof setTimeout> | undefined;
/** 画面が使う条件。URLへの書き込みは遅らせるため、書き込み待ちの間はこちらが新しい */
const now = (): string => current || location.hash;
const subscribe = (cb: () => void) => {
  const onHash = () => { clearTimeout(timer); current = ""; cb(); };
  addEventListener("hashchange", onHash);
  addEventListener(CHANGE, cb);
  return () => { removeEventListener("hashchange", onHash); removeEventListener(CHANGE, cb); };
};

/** その画面だけで使う条件。別の画面へ移るときは引き継がない */
const LOCAL: Partial<View> = { panel: "", sim: "", q: "", ev: "", mode: "", item: "" };
/** 別ページへのリンク先。今の条件を引き継ぎ、patch だけ変える */
export const href = (page: Page, patch: Partial<View> = {}): string => format({ ...parse(now()), ...LOCAL, ...patch, page });
/** いまの画面のまま条件だけを変えるリンク先（施策比較を開くときなど、戻るボタンで閉じられるようにする） */
export const here = (patch: Partial<View>): string => format({ ...parse(now()), ...patch });

let last = 0;
/**
 * 同じページの中で条件を変える。履歴は増やさない。
 * Safari は replaceState を30秒に100回までしか受け付けないため、スライダーの操作中は間引き、止まってから最後の値を書く。
 */
export function setView(patch: Partial<View>): void {
  current = format({ ...parse(now()), ...patch });
  dispatchEvent(new Event(CHANGE));
  clearTimeout(timer);
  const write = () => { last = Date.now(); history.replaceState(history.state, "", current); current = ""; };
  if (Date.now() - last > 400) write(); else timer = setTimeout(write, 200);
}
export const useView = (): View => parse(useSyncExternalStore(subscribe, now));
