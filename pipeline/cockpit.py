"""経営コックピット画面のデータ。金額は丸め前の百万円、台数は1台単位で渡し、原本のセル番地を残す。"""

from datetime import UTC
from zoneinfo import ZoneInfo

import openpyxl
import pandas as pd

from pipeline.extract_ir import HIST, QUARTER_COLS, SHEET
from pipeline.paths import RAW_IR
from pipeline.validate import ref

# (シート名の先頭, 指標, 列のずれ, [(行, 市場・国, 上位区分)])。列のずれは輸出シートの列番号との差
VOLUME_SHEETS = [
    ("Global Production Volume", "production", 1,
     [(7, "日本", None), (10, "米国", None), (11, "メキシコ", "NMEX"), (12, "メキシコ", "COMPAS"), (14, "英国", None)]),
    ("Consolidated Sales Volume", "consolidated_sales", -1,
     [(5, "日本", None), (6, "北米", None), (7, "米国", "北米"), (8, "カナダ", "北米"), (9, "メキシコ", "北米"),
      (10, "欧州", None), (11, "アジア", None), (15, "その他", None), (21, "合計", None)]),
]


def workbook_date(name: str) -> str:
    """Excel の最終更新日（UTC で記録されているため日本時間に直す）。"""
    m = openpyxl.load_workbook(RAW_IR / name, read_only=True).properties.modified
    return f"{m.replace(tzinfo=UTC).astimezone(ZoneInfo('Asia/Tokyo')):%Y-%m-%d}"


def market_volumes() -> pd.DataFrame:
    wb = openpyxl.load_workbook(RAW_IR / SHEET, data_only=True)
    rows = []
    for prefix, measure, shift, items in VOLUME_SHEETS:
        ws = next(w for w in wb if w.title.startswith(prefix))
        for r, name, parent in items:
            for (fy, period), c in QUARTER_COLS.items():
                cell = ws.cell(r, c + shift)
                if isinstance(cell.value, (int, float)):
                    rows.append(dict(measure=measure, market=name, parent=parent, fiscal_year=fy, period=period,
                                     units=int(cell.value), source=f"{SHEET} {ws.title}!{cell.coordinate}"))
    df = pd.DataFrame(rows)
    # メキシコは2工場の合計で見せる。元のセルは両方残す
    keys = ["measure", "market", "fiscal_year", "period"]
    plants = df.parent.isin(["NMEX", "COMPAS"])
    merged = df[plants].groupby(keys, as_index=False).agg(units=("units", "sum"), source=("source", " + ".join))
    return pd.concat([df[~plants], merged.assign(parent=None)], ignore_index=True)


def customer_sales() -> pd.DataFrame:
    c = ref("segments")["customer_sales"]
    return pd.DataFrame([dict(region=k, fiscal_year=int(fy), value=v, unit=c["unit"], source=c["source"])
                         for fy, vals in c["values"].items() for k, v in vals.items()])


def cells(source: pd.Series) -> pd.Series:
    """出典の文字列から、セル番地だけを取り出す（合算した行は「・」でつなぐ）。"""
    return source.str.findall(r"\b[A-Z]{1,2}\d+\b(?=$| \+)").str.join("・")


def volumes(df: pd.DataFrame, name: str) -> list[dict]:
    return [dict(name=n, fy=int(y), period=p, units=int(u), cell=c) for n, y, p, u, c in
            zip(df[name], df.fiscal_year, df.period, df.units, cells(df.source), strict=True)]


def payload(fin: pd.DataFrame, exports: pd.DataFrame, markets: pd.DataFrame) -> dict:
    reg = fin[fin.segment.str.startswith("所在地:") & ~fin.segment.str.endswith("合計")]
    reg = reg.assign(name=reg.segment.str.split(":").str[1], cell=cells(reg.source))
    wide = reg.pivot(index=["name", "fiscal_year", "period"], columns="metric", values=["value", "cell"])
    regions = []
    for (name, fy, period), r in wide.iterrows():
        v, c = r["value"], r["cell"]
        regions.append(dict(name=name, fy=int(fy), period=period, sales=int(v.net_sales), op=int(v.operating_profit),
                            cells=f"{c.net_sales}・{c.operating_profit}"))
    con = fin[(fin.segment == "連結") & fin.metric.isin(["net_sales", "operating_profit"])]
    con = con.pivot(index=["fiscal_year", "period"], columns="metric", values="value")
    exp = exports.assign(key=exports.area.str.replace("\n", " ") + "/" + exports.country)
    c = customer_sales()
    return dict(
        basis_date=workbook_date(HIST), sheet_date=workbook_date(SHEET), docs=dict(hist=HIST, sheet=SHEET), regions=regions,
        consolidated=[dict(fy=int(fy), period=p, sales=int(r.net_sales), op=int(r.operating_profit))
                      for (fy, p), r in con.iterrows()],
        customers=[dict(name=n, fy=int(y), value=int(v)) for n, y, v in zip(c.region, c.fiscal_year, c.value, strict=True)],
        exports=volumes(exp, "key"), production=volumes(markets[markets.measure == "production"], "market"),
        market_sales=volumes(markets[markets.measure == "consolidated_sales"], "market"), segments=ref("segments"))
