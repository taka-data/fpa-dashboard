/**
 * ブラウザ内の DuckDB。初期表示には使わず、最初に query() が呼ばれたときだけ本体を読み込む。
 * GitHub Pages は COOP/COEP ヘッダーを付けられないため、単一スレッド版だけを同梱する。
 * データは Parquet ではなく DuckDB 形式で配る。Parquet を読むには外部サイトから拡張を取得する必要があり、
 * 通信が制限された環境で動かなくなるため（read_parquet('https://…') を書けば、その時点で拡張が読み込まれる）。
 */
import * as duckdb from "@duckdb/duckdb-wasm";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";

const DB_FILE = "nissan.duckdb";

export const TABLES = {
  monthly: "月次の販売・生産・輸出（地域別）", us_models: "米国の車種別販売（月次）",
  financials: "損益・CF・セグメント（年次・四半期）", exports_by_country: "日本からの仕向国別輸出（四半期）",
  market_volumes: "国別の生産台数と仕向地別の連結売上台数", customer_sales: "顧客所在地別の売上高（年次）",
  roic_segments: "事業別のROICとWACC", roic_regions: "自動車の地域別ROICとWACC", roic_finance: "販売金融の国別ROICとWACC",
  roic_companies: "会社別のROICとWACC", wacc_countries: "国別のWACC（自動車、30か国）",
  waterfall: "営業利益の増減要因", causal_summary: "関税の推定結果", causal_path: "月ごとの推定値",
  causal_placebo: "プラセボ検定の分布", monthly_revisions: "月次実績の改定履歴",
  forecasts: "会社予想の推移（連結）", bonds: "社債の明細", borrowings: "借入金とリース債務の明細", debt_maturity: "年限別の返済予定額", checks: "整合性検証の結果",
} as const;

export type Cell = string | number | boolean | null;
export type Result = { columns: string[]; numeric: boolean[]; rows: Cell[][]; ms: number };

let connection: Promise<duckdb.AsyncDuckDBConnection> | null = null;

async function open(): Promise<duckdb.AsyncDuckDBConnection> {
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker }, eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(bundle.mainWorker!));
  await db.instantiate(bundle.mainModule);
  const res = await fetch(`${import.meta.env.BASE_URL}data/${DB_FILE}`);
  if (!res.ok) throw new Error(`${DB_FILE} を読み込めませんでした（HTTP ${res.status}）`);
  await db.registerFileBuffer(DB_FILE, new Uint8Array(await res.arrayBuffer()));
  const conn = await db.connect();
  await conn.query(`ATTACH '${DB_FILE}' AS nissan (READ_ONLY)`);
  await conn.query("USE nissan");
  return conn;
}

/** 接続は使い回す。初期化に失敗したら次の呼び出しでやり直せるよう破棄する。 */
export function connect(): Promise<duckdb.AsyncDuckDBConnection> {
  connection ??= open().catch((e) => { connection = null; throw e; });
  return connection;
}

function toCell(v: unknown, type: string): Cell {
  if (v === null || v === undefined) return null;
  if (type.startsWith("Date")) return new Date(Number(v)).toISOString().slice(0, 10);
  if (type.startsWith("Timestamp")) return new Date(Number(v)).toISOString().slice(0, 19).replace("T", " ");
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  return String(v);
}

export async function query(sql: string): Promise<Result> {
  const conn = await connect();
  const t0 = performance.now();
  // HUGEINT と DECIMAL は Arrow では 128bit 配列になるため、DuckDB 側で DOUBLE に寄せる
  const body = sql.trim().replace(/;\s*$/, "");
  const isSelect = /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*(select|with|from)\b/i.test(body);
  let text = body;
  if (isSelect) {
    const cols = (await conn.query(`DESCRIBE ${body}`)).toArray().map((r) => ({ name: String(r.column_name), type: String(r.column_type) }));
    const wide = cols.filter((c) => /^(HUGEINT|UHUGEINT|DECIMAL)/.test(c.type)).map((c) => `"${c.name.replaceAll('"', '""')}"`);
    if (wide.length) text = `SELECT * REPLACE (${wide.map((c) => `${c}::DOUBLE AS ${c}`).join(", ")}) FROM (${body}\n)`;
  }
  const table = await conn.query(text);
  const types = table.schema.fields.map((f) => String(f.type));
  const columns = table.schema.fields.map((f) => f.name);
  const rows = Array.from({ length: table.numRows }, (_, i) => types.map((ty, j) => toCell(table.getChildAt(j)?.get(i), ty)));
  return { columns, numeric: types.map((t) => /^(Int|Uint|Float)/.test(t)), rows, ms: performance.now() - t0 };
}
