const MINUS = "−";
export const num = (v: number, digits = 0): string => {
  // 80.05 が内部で 80.0499… になり、切り下げられるのを防ぐ
  const t = Number(Math.abs(v).toPrecision(12)).toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (v < 0 && /[1-9]/.test(t) ? MINUS : "") + t; // 丸めて0になる値に符号を付けない
};
export const signed = (v: number, digits = 0): string => { const t = num(v, digits); return v > 0 && /[1-9]/.test(t) ? `+${t}` : t; };
export const pct = (v: number, digits = 0): string => `${num(v * 100, digits)}%`;
export const signedPct = (v: number, digits = 0): string => `${signed(v * 100, digits)}%`;
export const day = (iso: string): string => iso.replaceAll("-", ".");
/** 削減率。整数なら小数を省く */
export const rateText = (v: number): string => `${num(v, Number.isInteger(v) ? 0 : 2)}%`;
