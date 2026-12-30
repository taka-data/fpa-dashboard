import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Summary } from "./data";
import { build, DEMO_ASKS, match, suggestions } from "./genie";
import { events, UNCONNECTED } from "./news";
import { responder } from "./responder";
import { ASKS, DEFAULT, REGIONS, type View, YEARS } from "./view";

const s: Summary = JSON.parse(readFileSync(new URL("../../public/data/summary.json", import.meta.url), "utf-8"));
const view = (p: Partial<View> = {}): View => ({ ...DEFAULT, ...p }), answer = (p: Partial<View>) => build({ s, v: view(p) });

describe("Genie の登録済み回答", () => {
  it("欧州の回答が見本の文と一致する", () => {
    expect(answer({ ask: "change" }).q).toBe("欧州の赤字は拡大した？");
    expect(answer({ ask: "change" }).lead).toBe("営業損失は541.4億円。赤字幅は前期から446.3億円縮小しました。減益幅が最大の地域は日本です。");
  });
  it("四半期は、前年の同じ四半期と比べていると示す", () => {
    const a = answer({ ask: "change", period: "Q1" });
    expect(a.lead).toContain("赤字幅は前年同期から75.4億円広がりました。");
    expect(JSON.stringify(a)).not.toContain("前期");
  });
  it("関税の影響を、地域や商流に割り振らない", () => {
    expect(answer({ region: "日本", ask: "tariff" }).lead).toBe("連結への影響は2,860億円の減益です。日本への帰属額は確認できません。");
    expect(answer({ ask: "tariffRoute" }).lead).toMatch(/^算定できません。/);
  });
  it("日本→米国と米国→日本で、違う回答を返す", () => {
    const pick = (t: string) => answer({ ask: match(t, "欧州")[0].ask }).lead;
    expect(pick("日本から米国への輸出は？")).toContain("96,455台");
    for (const t of ["米国から日本への輸出は？", "アメリカ→日本の輸出は"]) expect(pick(t)).toContain("未取得");
  });
  it("受入試験5: WACCとKdは別の回答、同じ意味の質問は同じ本文になる", () => {
    const pick = (t: string) => { const [m] = match(t, "欧州"); return answer({ seg: "auto", ask: m.ask, bp: m.bp ?? 50 }); };
    const wacc = pick("WACCを50bp下げられる？"), kd = pick("Kdを50bp下げると？");
    expect([wacc.ask, kd.ask]).toEqual(["wacc50", "kd50"]);
    expect(wacc.lead).not.toBe(kd.lead);
    for (const t of ["WACCを50ベーシス下げるには", "ｗａｃｃを0.5%下げたい", "資本コストを50bp下げるには？"]) expect(pick(t)).toEqual(wacc);
    for (const t of ["借入金利が50bp下がると？", "負債コストが0.5ポイント下がったら"]) expect(pick(t)).toEqual(kd);
    expect(kd.lead).toBe("WACCは22.9bp下がり、8.97%から8.74%になります。");
    expect(wacc.lead).toContain("109bpの低下が必要");
  });
  it("別の地域を名指しした質問は、その地域を候補にする", () => {
    expect(match("日本の減益は関税のせい？", "欧州")[0]).toEqual({ ask: "tariff", region: "日本" });
    expect(match("北米から見た利益率", "欧州")[0]).toEqual({ ask: "margin", region: "北米" });
  });
  it("登録の無い質問には候補を出さない", () => { for (const t of ["株を買うべき？", "明日の天気", "", "社長は誰"]) expect(match(t, "欧州")).toEqual([]); });
  it("どの条件でも回答が壊れず、結果IDは条件が同じなら同じになる", () => {
    for (const data of ["public", "demo"] as const) for (const seg of ["all", "auto", "fin"] as const) for (const region of REGIONS) for (const fy of YEARS) for (const period of fy === 2026 ? ["H1"] as const : ["FY", "Q1", "Q4"] as const) for (const ask of ASKS) {
      const v = view({ data, seg, region, fy, period, ask }), a = build({ s, v }), text = JSON.stringify(a);
      if (/NaN|undefined|Infinity/.test(text) || a.id !== build({ s, v }).id || suggestions(v).includes(ask)) throw new Error(`${JSON.stringify(v)}\n${text}`);
    }
  });
  it("架空デモの回答に、日産の数値と出典を混ぜない", () => {
    for (const ask of DEMO_ASKS) { const a = answer({ data: "demo", ask }); expect([a.version, a.sources, a.sql]).toEqual(["架空デモ", [], undefined]); expect(a.scope).toContain("架空"); }
  });
  it("画面は差し替え可能な入口だけを使う", async () => {
    const c = { s, v: view() };
    expect(await responder.answer(c)).toEqual(build(c));
    expect(responder.label).toBe("デモ回答");
  });
});

describe("ニュース", () => {
  const all = events(s);
  it("受入試験1: 記事の質問が、Genie の同じ質問に届く", () => {
    for (const e of all) expect(match(e.question, e.ask.region ?? "欧州").map((m) => m.ask), e.question).toContain(e.ask.ask);
    for (const e of all) expect(match(e.question, e.ask.region ?? "欧州")[0].ask, e.question).toBe(e.ask.ask);
  });
  it("影響額の大きい順に並び、未算定は後ろに置く", () => {
    const x = all.map((e) => (e.amount === null ? -1 : Math.abs(e.amount)));
    expect(x).toEqual([...x].sort((a, b) => b - a));
    expect(JSON.stringify(all)).not.toMatch(/NaN|undefined|Infinity/);
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
  });
  it("データの無い分類は、0件ではなく未接続とする", () => { for (const cat of ["management", "sales", "production", "customer"]) expect(all.some((e) => e.cat === cat) || UNCONNECTED.some((u) => u.cat === cat)).toBe(true); });
});
