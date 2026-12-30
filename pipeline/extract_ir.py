"""IR Excel（主要財務値推移・台数データシート）を縦持ちの表にする。"""

import openpyxl
import pandas as pd

from pipeline.paths import RAW_IR

HIST = "20254th_Historical_financial_data.xlsx"
SHEET = "20254th_datasheet_799.xlsx"

# (行, 区分, 指標, 単位)。行番号は原本の行に対応し、出典としてそのまま残す
PL_ROWS = [
    (6, "連結", "global_production", "千台"), (7, "連結", "global_sales", "千台"),
    (8, "連結", "consolidated_sales", "千台"),
    (13, "連結", "net_sales", "百万円"), (14, "連結", "cogs", "百万円"),
    (15, "連結", "gross_profit", "百万円"), (17, "連結", "sga", "百万円"),
    (18, "連結", "operating_profit", "百万円"), (20, "連結", "non_operating", "百万円"),
    (21, "連結", "ordinary_income", "百万円"), (22, "連結", "special_items", "百万円"),
    (23, "連結", "pretax_income", "百万円"), (24, "連結", "income_taxes", "百万円"),
    (25, "連結", "minority_interest", "百万円"), (26, "連結", "net_income", "百万円"),
    (31, "連結", "rnd", "百万円"), (33, "連結", "capex", "百万円"), (35, "連結", "depreciation", "百万円"),
    *[(r, f"所在地:{n}", m, "百万円") for r0, n in
      [(39, "日本"), (42, "北米"), (45, "欧州"), (48, "アジア"), (51, "その他"), (54, "消去"), (56, "合計")]
      for r, m in [(r0, "net_sales"), (r0 + 1, "operating_profit")]],
    *[(r, f"事業:{n}", m, "百万円") for r0, n in
      [(62, "自動車"), (65, "販売金融"), (68, "消去"), (70, "合計")]
      for r, m in [(r0, "net_sales"), (r0 + 1, "operating_profit")]],
    (76, "連結", "total_assets", "百万円"), (77, "連結", "equity", "百万円"),
    (81, "連結", "cf_operating", "百万円"), (82, "連結", "cf_investing", "百万円"),
    (83, "連結", "cf_financing", "百万円"), (84, "自動車事業", "fcf", "百万円"),
    (85, "自動車事業", "cash", "百万円"), (86, "自動車事業", "net_cash", "百万円"),
    (97, "連結", "usdjpy_ytd", "円"), (99, "連結", "eurjpy_ytd", "円"),
]


def periods(ws) -> dict[int, tuple[int, str]]:
    """列番号 → (年度, Q1..Q4|FY)。FY2024 は通期が「YTD」と書かれている。"""
    out, fy = {}, None
    for c in range(1, ws.max_column + 1):
        top, sub = ws.cell(4, c).value, ws.cell(5, c).value
        if isinstance(top, str) and top.startswith("FY"):
            fy = int(top[2:])
        if fy is None:
            continue
        if fy < 2024:
            out[c] = (fy, "FY")
        elif sub:
            out[c] = (fy, "FY" if sub in ("YTD", "Full Year") else str(sub))
    return out


def financials() -> pd.DataFrame:
    ws = openpyxl.load_workbook(RAW_IR / HIST, data_only=True).worksheets[0]
    cols = periods(ws)
    rows = []
    for r, segment, metric, unit in PL_ROWS:
        for c, (fy, period) in cols.items():
            v = ws.cell(r, c).value
            if isinstance(v, (int, float)):
                rows.append(dict(segment=segment, metric=metric, fiscal_year=fy, period=period,
                                 value=float(v), unit=unit,
                                 source=f"{HIST} {ws.cell(r, c).coordinate}"))
    return pd.DataFrame(rows)


QUARTER_COLS = {(2023, "FY"): 4, (2024, "Q1"): 5, (2024, "Q2"): 6, (2024, "Q3"): 8, (2024, "Q4"): 10,
                (2024, "FY"): 12, (2025, "Q1"): 13, (2025, "Q2"): 14, (2025, "Q3"): 16, (2025, "Q4"): 18, (2025, "FY"): 20}


def exports_by_country() -> pd.DataFrame:
    """日本からの仕向国別輸出（四半期）。月次実績より細かい国別が分かる唯一の公表値。"""
    wb = openpyxl.load_workbook(RAW_IR / SHEET, data_only=True)
    ws = next(w for w in wb if w.title.startswith("NML"))
    rows, area = [], None
    for r in range(5, 27):
        area = ws.cell(r, 2).value or area
        name = ws.cell(r, 3).value or area
        for (fy, q), c in QUARTER_COLS.items():
            v = ws.cell(r, c).value
            if isinstance(v, (int, float)):
                rows.append(dict(area=area, country=name, is_total=name in ("Total", "Grand Total"),
                                 fiscal_year=fy, period=q, units=int(v),
                                 source=f"{SHEET} {ws.title}!{ws.cell(r, c).coordinate}"))
    return pd.DataFrame(rows)


if __name__ == "__main__":
    f = financials()
    print(len(f), f.period.value_counts().to_dict())
    print(f[(f.metric == "operating_profit") & (f.period == "FY") & (f.segment == "連結")].to_string())
    e = exports_by_country()
    print(e[e.period == "FY"].pivot_table(index=["area", "country"], columns="fiscal_year", values="units"))
