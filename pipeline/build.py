"""抽出 → 検証 → 因果推論 → Parquet と初期表示用 JSON の出力。`uv run python -m pipeline.build`"""

import hashlib
import json
from datetime import datetime
from zoneinfo import ZoneInfo

import duckdb
import pandas as pd

from pipeline import capital, causal, cockpit, extract_ir, extract_monthly, plan, validate
from pipeline.paths import CURATED, WEB_DATA

OKU = 100  # 百万円 → 億円
WEB_DB = "nissan.duckdb"


def rec(df: pd.DataFrame) -> list[dict]:
    return json.loads(df.to_json(orient="records", force_ascii=False))


def marginal_profit(fin: pd.DataFrame) -> dict:
    """会社開示の台数影響額 ÷ 連結売上台数の増減 = 1台あたり限界利益（国別構成の変化を含む概算）。"""
    sp = validate.ref("sales_performance")
    v = fin[(fin.metric == "consolidated_sales")].set_index(["fiscal_year", "period"]).value
    out = {}
    for key, period, effect in (("fy", "FY", sp["volume"][-1]["volume"]), ("q4", "Q4", sp["q4_volume_effect"])):
        delta = v[(2025, period)] - v[(2024, period)]
        out[key] = dict(effect_oku=effect, delta_k_units=round(delta, 1),
                        yen10k_per_unit=round(effect * 1e8 / (delta * 1e3) / 1e4, 1))
    return out


def summary(fin, monthly, revisions, checks, cs, path, exports, markets, roic, counts) -> dict:
    con = fin[fin.segment.isin(["連結", "自動車事業"])]
    yen = con.unit == "百万円"
    con = con.assign(value=con.value.where(~yen, con.value / OKU).round(3))
    annual = con[con.period == "FY"].pivot(index="fiscal_year", columns="metric", values="value").reset_index()
    quarterly = con[con.period != "FY"].pivot(index=["fiscal_year", "period"], columns="metric", values="value").reset_index()
    seg = fin[fin.segment.str.contains(":") & ~fin.segment.str.endswith("合計")]
    seg = seg.assign(value=(seg.value / OKU).round(1), axis=seg.segment.str.split(":").str[0],
                     name=seg.segment.str.split(":").str[1])
    return dict(
        as_of=str(max(monthly.month)), annual=rec(annual), quarterly=rec(quarterly),
        segments=rec(seg[["axis", "name", "metric", "fiscal_year", "period", "value"]]),
        waterfall=validate.ref("waterfall"), sales_performance=validate.ref("sales_performance"),
        facts=validate.ref("facts"), marginal_profit=marginal_profit(fin), checks=rec(checks),
        causal_summary=rec(cs), causal_path=rec(path[["design", "month", "effect", "counterfactual", "actual"]]),
        cockpit=cockpit.payload(fin, exports, markets), capital=roic, tables=counts, **plan.payload(monthly, revisions))


def stamp(js: dict) -> dict:
    """データ版は中身から決める。同じデータなら、作り直しても同じ版になる。"""
    body = json.dumps(js, ensure_ascii=False, sort_keys=True)
    now = datetime.now(ZoneInfo("Asia/Tokyo"))
    return dict(version=hashlib.sha256(body.encode()).hexdigest()[:8], built_at=f"{now:%Y-%m-%d %H:%M}") | js


def write_web_db(con: duckdb.DuckDBPyConnection, names: list[str]) -> int:
    """画面用に Parquet を DuckDB 形式の1ファイルへまとめる。

    ブラウザの DuckDB は Parquet を読むたびに extensions.duckdb.org から拡張を取得するため、
    その通信が遮断される環境では動かない。DuckDB 形式なら本体だけで読める。
    """
    path = WEB_DATA / WEB_DB
    path.unlink(missing_ok=True)
    con.execute(f"ATTACH '{path}' AS web (BLOCK_SIZE 16384, STORAGE_VERSION 'v1.2.0')")
    for name in names:
        con.execute(f"CREATE TABLE web.{name} AS SELECT * FROM read_parquet('{CURATED / name}.parquet')")
    con.execute("CHECKPOINT web")
    con.execute("DETACH web")
    return path.stat().st_size


def main() -> None:
    monthly, models, revisions = extract_monthly.extract()
    fin, exports = extract_ir.financials(), extract_ir.exports_by_country()
    markets, customers = cockpit.market_volumes(), cockpit.customer_sales()
    model = capital.Model(fin)
    roic = capital.rounded(model.run())
    extra = pd.DataFrame(capital.checks(model, roic, fin) + plan.checks(fin))
    checks = pd.concat([validate.run(fin, monthly, models, exports, markets), extra], ignore_index=True)
    if (checks.status == "error").any():
        raise SystemExit("未説明の不一致があります:\n" + checks[checks.status == "error"].to_string())
    out = causal.run(monthly)
    wf = pd.DataFrame([dict(statement=k, driver=d["name"], kind=d["kind"], item=c["name"],
                            value_oku=c["value"], source=w["source"])
                       for k, w in validate.ref("waterfall").items() for d in w["drivers"]
                       for c in (d["children"] or [dict(name=d["name"], value=d["value"])])])
    tables = dict(financials=fin, monthly=monthly, us_models=models, exports_by_country=exports,
                  market_volumes=markets, customer_sales=customers, monthly_revisions=revisions,
                  waterfall=wf, checks=checks, **capital.tables(roic), **plan.tables(), **out)
    CURATED.mkdir(parents=True, exist_ok=True)
    WEB_DATA.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    for name, df in tables.items():
        con.register("t", df)
        path = CURATED / f"{name}.parquet"
        con.execute(f"COPY (SELECT * FROM t) TO '{path}' (FORMAT parquet, COMPRESSION snappy)")
        con.unregister("t")
        print(f"{name:20s} {len(df):6,d} 行 {path.stat().st_size / 1024:7.1f} KB")
    size = write_web_db(con, list(tables))
    print(f"{WEB_DB:20s} {size / 1024:7.1f} KB")
    js = stamp(summary(fin, monthly, revisions, checks, out["causal_summary"], out["causal_path"], exports, markets, roic,
                       {name: len(df) for name, df in tables.items()}))
    (WEB_DATA / "summary.json").write_text(json.dumps(js, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"summary.json {(WEB_DATA / 'summary.json').stat().st_size / 1024:.1f} KB")
    print(checks[["category", "check_name", "n", "failures", "status", "detail"]].to_string())


if __name__ == "__main__":
    main()
