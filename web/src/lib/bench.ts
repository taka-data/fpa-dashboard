/** 「今までの方法」と「この画面」で、同じ作業にかかった時間の記録。測る前に削減時間は出さない */
export const TASKS = [["find", "資料を探す"], ["check", "数字を照合する"], ["copy", "議案に転記する"]] as const;
export const WAYS = [["old", "今までの方法"], ["new", "この画面"]] as const;
export type Task = (typeof TASKS)[number][0];
export type Way = (typeof WAYS)[number][0];
export type Lap = { task: Task; way: Way; sec: number; at: string };
/** 計測中の作業。画面を移っても続くよう、ページの外側で持つ */
export type Timer = { task: Task; way: Way; start: number };
export const median = (x: number[]): number | null => { if (!x.length) return null; const s = [...x].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function result(laps: Lap[], task: Task) {
  const of = (way: Way) => laps.filter((l) => l.task === task && l.way === way).map((l) => l.sec), old = of("old"), now = of("new"), a = median(old), b = median(now);
  return { old: a, now: b, nOld: old.length, nNew: now.length, diff: a === null || b === null ? null : b - a };
}
const KEY = "rapidbase-bench-v1";
const valid = (x: unknown): x is Lap => { const l = x as Lap; return !!l && TASKS.some(([k]) => k === l.task) && WAYS.some(([k]) => k === l.way) && Number.isFinite(l.sec) && l.sec >= 0 && typeof l.at === "string"; };
export const loadLaps = (st: Pick<Storage, "getItem">): Lap[] => { try { const v: unknown = JSON.parse(st.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.filter(valid) : []; } catch { return []; } };
export const saveLaps = (st: Pick<Storage, "setItem">, laps: Lap[]): void => { try { st.setItem(KEY, JSON.stringify(laps)); } catch { /* 保存できない環境では、開いている間だけ残る */ } };
