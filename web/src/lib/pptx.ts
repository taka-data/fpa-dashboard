import type { Doc } from "./agenda";

/**
 * 議案から PowerPoint（.pptx）を作る。
 * 必要なのは文字と表の4枚だけなので、ライブラリを増やさず、Office Open XML の最小構成を直接書いている。
 */
const esc = (s: string): string => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const emu = (inch: number): number => Math.round(inch * 914400);
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const rels = (list: [string, string][]): string => `${HEAD}<Relationships xmlns="${PKG}">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${type.startsWith("http") ? type : `${REL}/${type}`}" Target="${target}"/>`).join("")}</Relationships>`;

const W = 13.333, M = 0.6, BODY_TOP = 1.5, BODY_BOTTOM = 6.6, LABEL = 2.3;
const frame = (x: number, y: number, w: number, h: number, rot = 0): string => `<a:xfrm${rot ? ` rot="${rot * 60000}"` : ""}><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>`;
const color = (c: string): string => `<a:solidFill><a:schemeClr val="${c}"/></a:solidFill>`;

/** 全角を1、半角を0.62として数えた幅（文字数）。改行位置の端数のぶん、実際より少し広く見積もる */
const width = (s: string): number => [...s].reduce((a, c) => a + (c.charCodeAt(0) < 0x2e80 ? 0.62 : 1), 0);
const linesOf = (s: string, inch: number, pt: number): number => s.split("\n").reduce((a, l) => a + Math.max(1, Math.ceil(width(l) / Math.max(1, Math.floor((inch * 72) / pt)))), 0);
/** 行の高さはポイントで固定する。日本語フォントは行間が製品ごとに違い、比率で指定すると枠からあふれる */
const LEAD = 1.35, PAD = 0.08, rowHeight = (text: string, inch: number, pt: number): number => (linesOf(text, (inch - 0.2) * 0.97, pt) * pt * LEAD) / 72 + PAD * 2;
/** 枠に収まる最大の文字サイズ。長い文でも切り落とさない */
const SIZES = [22, 20, 18, 16, 14, 13, 12, 11, 10, 9, 8];
function fit(texts: string[], inch: number, height: number, max: number): number {
  return SIZES.find((pt) => pt <= max && texts.reduce((a, t) => a + rowHeight(t, inch, pt), 0) <= height) ?? SIZES[SIZES.length - 1];
}

const para = (s: string, pt: number, o: { bold?: boolean; fill?: string; right?: boolean } = {}): string => s.split("\n").map((l) => {
  const pr = `lang="ja-JP" altLang="en-US" sz="${pt * 100}"${o.bold ? ' b="1"' : ""} dirty="0"`, fill = color(o.fill ?? "tx1");
  return `<a:p><a:pPr${o.right ? ' algn="r"' : ""}><a:lnSpc><a:spcPts val="${Math.round(pt * LEAD * 100)}"/></a:lnSpc></a:pPr>${l ? `<a:r><a:rPr ${pr}>${fill}</a:rPr><a:t>${esc(l)}</a:t></a:r>` : `<a:endParaRPr ${pr}/>`}</a:p>`;
}).join("");
const none = (t: string): string => `<a:${t} w="0"><a:noFill/></a:${t}>`, line = (t: string): string => `<a:${t} w="6350">${color("bg2")}</a:${t}>`;
const cell = (body: string): string => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${body}</a:txBody><a:tcPr marL="${emu(0.1)}" marR="${emu(0.1)}" marT="${emu(PAD)}" marB="${emu(PAD)}">${none("lnL")}${none("lnR")}${none("lnT")}${line("lnB")}<a:noFill/></a:tcPr></a:tc>`;
type Row = { h: number; cells: string[] };
const table = (id: number, name: string, x: number, y: number, cols: number[], rows: Row[], header: boolean): string => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${name}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(cols.reduce((a, b) => a + b, 0))}" cy="${rows.reduce((a, r) => a + emu(r.h), 0)}"/></p:xfrm>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${header ? ' firstRow="1"' : ' firstCol="1"'}/><a:tblGrid>${cols.map((c) => `<a:gridCol w="${emu(c)}"/>`).join("")}</a:tblGrid>${rows.map((r) => `<a:tr h="${emu(r.h)}">${r.cells.map(cell).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

const box = (id: number, name: string, xfrm: string, body: string, ph = "", anchor = "t"): string => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr${ph ? '><a:spLocks noGrp="1"/></p:cNvSpPr>' : ' txBox="1"/>'}<p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrm}${ph ? "" : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>'}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const field = (n: number, pt = 10): string => `<a:p><a:pPr algn="r"/><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ja-JP" sz="${pt * 100}">${color("tx2")}</a:rPr><a:t>${n}</a:t></a:fld><a:endParaRPr lang="ja-JP" sz="${pt * 100}"/></a:p>`;
const TITLE = frame(M, 0.75, W - M * 2, 0.6), FOOT = frame(M, 6.85, W - M * 2 - 1, 0.4), NUM = frame(W - M - 0.8, 6.85, 0.8, 0.4);

function slide(d: Doc, i: number): string {
  const p = d.pages[i], full = W - M * 2, height = BODY_BOTTOM - BODY_TOP, right = p.rows ? 5.0 : 0, left = full - right - (p.rows ? 0.4 : 0), text = left - LABEL;
  const pt = fit(p.blocks.map((b) => b.text), text, height, i === 0 ? 22 : 16), label = Math.min(pt, 14);
  let shapes = box(2, "タイトル", "", `<a:p><a:r><a:rPr lang="ja-JP" altLang="en-US" dirty="0"/><a:t>${esc(p.head)}</a:t></a:r></a:p>`, '<p:ph type="title"/>')
    + box(3, "件名", frame(M, 0.38, full, 0.3), para(`${d.demo ? "架空デモ　" : ""}${d.type}　${d.title.replace(/\n/g, " ")}`, width(d.title) > 60 ? 10 : 12, { fill: "tx2" }))
    + table(4, "本文", M, BODY_TOP, [LABEL, text], p.blocks.map((b) => ({ h: rowHeight(b.text, text, pt), cells: [para(b.label, label, { fill: "tx2" }), para(b.text, pt)] })), false);
  if (p.rows) {
    const size = p.rows.length > 11 ? 11 : 12, cols = [3.0, 1.2, 0.8], h = Math.min(height / p.rows.length, (size * LEAD) / 72 + PAD * 2);
    shapes += table(5, "採用した数値", M + left + 0.4, BODY_TOP, cols, p.rows.map((r, n) => ({ h, cells: r.map((x, k) => para(x, size, { right: k === 1, fill: n === 0 ? "tx2" : "tx1" })) })), true);
  }
  shapes += box(6, "版と区分", "", para(d.meta, 10, { fill: "tx2" }), '<p:ph type="ftr" sz="quarter" idx="11"/>') + box(7, "ページ番号", "", field(i + 1), '<p:ph type="sldNum" sz="quarter" idx="12"/>');
  // 透かしは文字の下に敷く
  const mark = d.demo ? box(8, "透かし", frame(2.2, 2.9, 9, 1.7, 335), `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="ja-JP" sz="8800" b="1">${color("bg2")}</a:rPr><a:t>架空デモ</a:t></a:r></a:p>`, "", "ctr") : "";
  return `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${TREE}${mark}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

const ph = (id: number, name: string, type: string, xfrm: string, body: string, anchor: string): string => box(id, name, xfrm, body, type, anchor);
const frameShapes = (): string => ph(2, "タイトル", '<p:ph type="title"/>', TITLE, '<a:p><a:r><a:rPr lang="ja-JP"/><a:t>タイトル</a:t></a:r></a:p>', "b") + ph(3, "フッター", '<p:ph type="ftr" sz="quarter" idx="11"/>', FOOT, '<a:p><a:endParaRPr lang="ja-JP" sz="1000"/></a:p>', "t") + ph(4, "ページ番号", '<p:ph type="sldNum" sz="quarter" idx="12"/>', NUM, field(1), "t");
const levels = (pt: number): string => Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr marL="0" algn="l"><a:defRPr sz="${pt * 100}">${color("tx1")}<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl${i + 1}pPr>`).join("");
const MASTER = `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr>${color("bg1")}<a:effectLst/></p:bgPr></p:bg><p:spTree>${TREE}${frameShapes()}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="2800" b="1">${color("tx1")}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${levels(16)}</p:bodyStyle><p:otherStyle>${levels(16)}</p:otherStyle></p:txStyles></p:sldMaster>`;
const LAYOUT = `${HEAD}<p:sldLayout ${NS} type="titleOnly" preserve="1"><p:cSld name="議案"><p:spTree>${TREE}${frameShapes()}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const rgb = (n: string, v: string): string => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`, solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="議案"><a:themeElements><a:clrScheme name="議案">${rgb("dk1", "17202B")}${rgb("lt1", "FFFFFF")}${rgb("dk2", "55636F")}${rgb("lt2", "DFE5EA")}${rgb("accent1", "257DE0")}${rgb("accent2", "F47230")}${rgb("accent3", "00B894")}${rgb("accent4", "8A5CD6")}${rgb("accent5", "C62F3B")}${rgb("accent6", "8A97A3")}${rgb("hlink", "1763BD")}${rgb("folHlink", "55636F")}</a:clrScheme><a:fontScheme name="議案"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface="Yu Gothic"/><a:cs typeface=""/><a:font script="Jpan" typeface="Yu Gothic"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface="Yu Gothic"/><a:cs typeface=""/><a:font script="Jpan" typeface="Yu Gothic"/></a:minorFont></a:fontScheme><a:fmtScheme name="議案"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}">${solid}</a:ln>`).join("")}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

/** パッケージの中身（パスと XML）。テストではこれを直接確かめる */
export function parts(d: Doc, now = new Date()): [string, string][] {
  const n = d.pages.length, at = now.toISOString().replace(/\.\d+Z$/, "Z"), PML = "application/vnd.openxmlformats-officedocument.presentationml";
  const over = (path: string, type: string): string => `<Override PartName="/${path}" ContentType="${type}"/>`;
  return [
    ["[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${over("ppt/presentation.xml", `${PML}.presentation.main+xml`)}${over("ppt/slideMasters/slideMaster1.xml", `${PML}.slideMaster+xml`)}${over("ppt/slideLayouts/slideLayout1.xml", `${PML}.slideLayout+xml`)}${d.pages.map((_, i) => over(`ppt/slides/slide${i + 1}.xml`, `${PML}.slide+xml`)).join("")}${over("ppt/theme/theme1.xml", "application/vnd.openxmlformats-officedocument.theme+xml")}${over("docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml")}${over("docProps/app.xml", "application/vnd.openxmlformats-officedocument.extended-properties+xml")}</Types>`],
    ["_rels/.rels", rels([["officeDocument", "ppt/presentation.xml"], ["http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"], ["extended-properties", "docProps/app.xml"]])],
    ["docProps/core.xml", `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(d.title)}</dc:title><dc:subject>${esc(d.meta)}</dc:subject><dcterms:created xsi:type="dcterms:W3CDTF">${at}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${at}</dcterms:modified></cp:coreProperties>`],
    ["docProps/app.xml", `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><Slides>${n}</Slides></Properties>`],
    ["ppt/presentation.xml", `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${d.pages.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ["ppt/_rels/presentation.xml.rels", rels([["slideMaster", "slideMasters/slideMaster1.xml"], ["theme", "theme/theme1.xml"], ...d.pages.map((_, i): [string, string] => ["slide", `slides/slide${i + 1}.xml`])])],
    ["ppt/slideMasters/slideMaster1.xml", MASTER], ["ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]])],
    ["ppt/slideLayouts/slideLayout1.xml", LAYOUT], ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([["slideMaster", "../slideMasters/slideMaster1.xml"]])],
    ["ppt/theme/theme1.xml", THEME],
    ...d.pages.flatMap((_, i): [string, string][] => [[`ppt/slides/slide${i + 1}.xml`, slide(d, i)], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([["slideLayout", "../slideLayouts/slideLayout1.xml"]])]]),
  ];
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (b: Uint8Array): number => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** 圧縮しない ZIP。4枚の議案なら数十KBで済む */
export function zip(files: [string, string][], now = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const list = files.map(([name, text]) => ({ name: enc.encode(name), data: enc.encode(text) })), out = new Uint8Array(list.reduce((a, f) => a + 76 + f.name.length * 2 + f.data.length, 22)), v = new DataView(out.buffer), starts: number[] = [], sums: number[] = [];
  let o = 0;
  const w16 = (x: number) => { v.setUint16(o, x, true); o += 2; }, w32 = (x: number) => { v.setUint32(o, x, true); o += 4; }, put = (b: Uint8Array) => { out.set(b, o); o += b.length; };
  const common = (i: number) => { const f = list[i]; w16(20); w16(0x0800); w16(0); w16(time); w16(date); w32(sums[i]); w32(f.data.length); w32(f.data.length); w16(f.name.length); w16(0); };
  list.forEach((f, i) => { starts[i] = o; sums[i] = crc32(f.data); w32(0x04034b50); common(i); put(f.name); put(f.data); });
  const dir = o;
  list.forEach((f, i) => { w32(0x02014b50); w16(20); common(i); w16(0); w16(0); w16(0); w32(0); w32(starts[i]); put(f.name); });
  const size = o - dir;
  w32(0x06054b50); w16(0); w16(0); w16(list.length); w16(list.length); w32(size); w32(dir); w16(0);
  return out;
}
export const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const toPptx = (d: Doc, now = new Date()): Uint8Array<ArrayBuffer> => zip(parts(d, now), now);
/** ファイル名に使えない文字を除く */
export const fileName = (d: Doc, version: number, ext: string): string => `${(d.demo ? "架空デモ_" : "") + d.title.replace(/[\\/:*?"<>|\s\u0000-\u001f]+/g, "_").slice(0, 60)}_第${version}版.${ext}`;
