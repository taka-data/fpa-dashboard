import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type AgendaItem, edited, exported, fromAnswer, fromPriority, fromRegion, fromScenario, load, regenerate, save, showValue, toDoc, toMarkdown, update } from "./agenda";
import type { Summary } from "./data";
import { build } from "./genie";
import { crc32, fileName, parts, toPptx } from "./pptx";
import { efficiency, priorities } from "./status";
import { DEFAULT, type View } from "./view";
import { baseOf, inputsOf, scenarios } from "./wacc";

const s: Summary = JSON.parse(readFileSync(new URL("../../public/data/summary.json", import.meta.url), "utf-8"));
const view = (p: Partial<View> = {}): View => ({ ...DEFAULT, ...p }), europe = { region: "欧州" as const, fy: 2025, period: "FY", rate: 2 };
const memory = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const scenario = (p: Partial<View>): AgendaItem => { const v = view(p), b = baseOf(s, v), i = inputsOf(b, v); return fromScenario(s, b, i, scenarios(b, i)); };
const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
/** スライドの文字を、段落ごとに取り出す */
const slides = (it: AgendaItem): string[] => parts(toDoc(it)).filter(([p]) => /slides\/slide\d\.xml$/.test(p)).map(([, x]) => [...x.matchAll(/<a:p>(.*?)<\/a:p>/g)].map((m) => [...m[1].matchAll(/<a:t>(.*?)<\/a:t>/g)].map((t) => unesc(t[1])).join("")).join("\n"));

describe("議案", () => {
  it("保存した数字、出典、版は、画面の条件や仮定を変えても変わらない", () => {
    const store = memory(), item = fromRegion(s, europe);
    expect(save(store, [item])).toBe(true);
    const back = load(store)[0], after = back.rows.find((r) => r.key === "after")!;
    expect(back).toEqual(item);
    expect([showValue(after), after.kind]).toEqual(["−187.03億円", "試算"]);
    expect(showValue(back.rows.find((r) => r.key === "delta")!)).toBe("+446.32億円");
    expect(back.rows.find((r) => r.key === "op")!.source).toBe("主要財務値推移 Y46");
    expect([back.text.due, back.text.decided, back.dataVersion]).toEqual(["", "", s.version]);
  });
  it("回答から作った議案は、件名が文として読め、対象と通貨を重ねて書かない", () => {
    const d = toDoc(fromAnswer(s, build({ s, v: view({ ask: "kd50", seg: "fin" }) })));
    expect(d.title).toBe("「借入金利が50bp下がると？」の確認");
    expect(d.meta).toContain("販売金融事業");
    expect(d.meta.split("／").filter((x) => x === "円")).toEqual(["円"]);
  });
  it("根拠が足りないものは調査承認案にし、決定事項は空のままにする", () => {
    const list = [fromRegion(s, europe), scenario({ seg: "auto" }), fromAnswer(s, build({ s, v: view({ ask: "refi" }) })), ...priorities(s).map((p) => fromPriority(s, p))];
    for (const it of list) { expect([it.type, it.text.decided]).toEqual(["調査承認案", ""]); expect(it.text.alternative).toContain("現状維持"); expect(JSON.stringify(it)).not.toMatch(/NaN|undefined|Infinity/); }
  });
  it("手で直した項目が分かり、作り直しても決定事項と残した項目は消えない", () => {
    let it = fromRegion(s, europe);
    it = update(update(update(it, "owner", "経理部"), "risk", "手直し"), "decided", "承認");
    expect(edited(it)).toEqual(["risk", "owner"]);
    const r = regenerate(it, ["owner"]);
    expect([r.text.owner, r.text.risk, r.text.decided]).toEqual(["経理部", it.generated.risk, "承認"]);
  });
  it("出力したあとに直すと、版が上がる", () => {
    const a = fromRegion(s, europe), b = exported(a, "Markdown");
    expect([update(a, "due", "x").version, update(b, "due", "x").version, update(update(b, "due", "x"), "due", "y").version]).toEqual([1, 2, 2]);
  });
  it("前の版の議案を、書いた内容ごと引き継ぐ", () => {
    const old = [{ id: "a", savedAt: "2026-12-01T00:00:00.000Z", basis: "2026-06-25", region: "欧州", fy: 2025, period: "FY", rate: 2, rows: [], text: { conclusion: "結論", decision: "決定", owner: "担当", due: "1月" } }];
    const [it] = load({ getItem: (k) => (k === "rapidbase-agenda-v1" ? JSON.stringify(old) : null) });
    expect([it.text.title, it.text.decision, it.text.owner, it.text.due, it.text.decided]).toEqual(["結論", "決定", "担当", "1月", ""]);
  });
  it("壊れた保存内容は無視する", () => { for (const bad of ["{", "null", '[{"id":1}]', '[{"id":"a","rows":[],"refs":[]}]', "[null]"]) expect(load({ getItem: () => bad })).toEqual([]); });
});

describe("出力", () => {
  const items: [string, AgendaItem][] = [["地域", fromRegion(s, europe)], ["施策", scenario({ seg: "auto" })], ["架空デモ", scenario({ data: "demo" })], ["回答", fromAnswer(s, build({ s, v: view({ ask: "black", seg: "auto" }) }))]];
  it.each(items)("受入試験6: %s の Markdown と PowerPoint に、同じ文・金額・版・出典が入る", (_, it) => {
    const md = toMarkdown(it), pages = slides(it), all = pages.join("\n");
    expect(pages).toHaveLength(4);
    toDoc(it).pages.forEach((p, i) => { for (const b of p.blocks) for (const l of b.text.split("\n")) { expect(pages[i]).toContain(l); expect(md).toContain(l); } });
    for (const r of it.rows) { expect(all).toContain(showValue(r)); expect(md).toContain(`| ${r.label} | ${showValue(r)} | ${r.kind} |`); }
    for (const p of pages) for (const x of [it.scope, "円", `第${it.version}版`, it.dataVersion]) expect(p).toContain(x);
    for (const p of pages) expect(p.includes("架空デモ")).toBe(it.demo);
  });
  it("XML に使えない文字を含む文でも、ファイルを壊さない", () => {
    const it = update(fromRegion(s, europe), "title", 'A&B <"確認">\u0000\u000b');
    for (const [p, x] of parts(toDoc(it))) expect(x.replace(/<[^<>]*>/g, ""), p).not.toMatch(/[<>\u0000-\u0008\u000b]|&(?!amp;|lt;|gt;|quot;)/);
    expect(slides(it)[0]).toContain('A&B <"確認">');
    expect(fileName(toDoc(it), 1, "pptx")).toBe("A&B_確認__第1版.pptx");
  });
  it("長い文でも切り落とさない", () => { const long = "長い文。".repeat(250), it = update(fromRegion(s, europe), "alternative", long); expect(slides(it)[2]).toContain(long); });
  it("ZIP の目次と検査値が正しい", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const b = toPptx(toDoc(items[0][1])), v = new DataView(b.buffer), end = b.length - 22;
    expect([v.getUint32(0, true), v.getUint32(end, true)]).toEqual([0x04034b50, 0x06054b50]);
    expect(v.getUint32(end + 12, true) + v.getUint32(end + 16, true)).toBe(end);
  });
});

it("受入試験3: コックピット、Genie、議案で、同じ事業の値と版が一致する", () => {
  for (const seg of ["auto", "fin", "all"] as const) {
    const v = view({ seg, ask: "black" }), e = efficiency(s, v), a = build({ s, v }), it = fromAnswer(s, a);
    if (seg !== "fin") expect(a.expect![2].value * 100).toBeCloseTo(e.eva!, 6);
    expect([a.version, it.dataVersion, it.refs[0].id]).toEqual([s.version, s.version, a.id]);
    expect(it.text.current).toContain(a.lead);
  }
  const ids = (["auto", "fin", "all"] as const).map((seg) => build({ s, v: view({ seg }) }).id);
  expect(new Set(ids).size).toBe(3); // 事業を変えると別の結果になり、前の回答とは取り違えない
});
