/** 端がきりの良い数字になる目盛り。0 を必ず含める。 */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const lo = Math.min(0, min), hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step - 1e-9); i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}
/** 12px の文字列のおよその幅。全角は 12px、半角は 7px とみなす */
export const textWidth = (s: string): number => [...s].reduce((a, c) => a + (c.charCodeAt(0) > 0xff ? 12 : 7), 0);
export const linear = (d0: number, d1: number, r0: number, r1: number) => (v: number): number => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
