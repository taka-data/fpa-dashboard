"""会社の見通し・目標と、社債・借入の明細。どちらも開示資料からの転記で、出典は data/reference/ に残す。"""

import pandas as pd

from pipeline.validate import ref, result

BASE = {"net_sales": "売上高", "operating_profit": "営業利益", "net_income": "純利益"}
# 画面の月次表に出す地域。小計だけの区分と、途中で廃止された区分は除く
MONTHLY = {
    "sales": ["Total", "Japan Total", "US", "Canada", "Mexico", "Europe", "China", "Others"],
    "production": ["Total", "Japan", "US", "Mexico", "UK", "China", "Others"],
    "exports": ["Total", "North America", "Europe", "Middle East", "Others"],
}
MONTHLY_FROM = "2024-04-01"


def rows_of(table: dict) -> list[dict]:
    return [dict(zip(table["columns"], r, strict=True)) for r in table["rows"]]


def tables() -> dict[str, pd.DataFrame]:
    p, f = ref("plan"), ref("funding")
    forecasts = [
        dict(fiscal_year=2025, published=r["published"], metric=m, value=r[m], unit="億円", source=r["source"])
        for r in p["forecast_fy2025"]["revisions"]
        for m in BASE
    ] + [
        dict(fiscal_year=2026, published=p["forecast_fy2026"]["published"], metric=m, value=p["forecast_fy2026"][m], unit="億円",
             source=p["forecast_fy2026"]["source"])
        for m in (*BASE, "capex", "depreciation", "rnd")
    ]
    m = f["maturity"]
    due = [dict(kind=k, bucket=b, value=v, unit=f["unit"], source=m["source"])
           for k, vs in m["rows"].items() for b, v in zip(m["buckets"], vs, strict=True)]
    return dict(
        forecasts=pd.DataFrame(forecasts),
        bonds=pd.DataFrame(rows_of(f["bonds"])).assign(source=f["source"] + " " + f["bonds"]["source"]),
        borrowings=pd.DataFrame(rows_of(f["borrowings"])).assign(source=f["source"] + " " + f["borrowings"]["source"]),
        debt_maturity=pd.DataFrame(due),
    )


def monthly_payload(monthly: pd.DataFrame, revisions: pd.DataFrame) -> dict:
    """月次の台数。最初に公表された値（速報）と、最も新しい資料の値を並べる。"""
    start = pd.Timestamp(MONTHLY_FROM)
    new = monthly[pd.to_datetime(monthly.month) >= start]
    months = sorted(new.month.unique())
    first = revisions.set_index(["measure", "region", "month"]).first_units.to_dict()
    vintages = sorted({f"{v:%Y-%m}" for v in new.vintage})
    rows = []
    for measure, regions in MONTHLY.items():
        for region in regions:
            r = new[(new.measure == measure) & (new.region == region)].set_index("month")
            if list(r.index.sort_values()) != months:
                raise ValueError(f"月次の欠落: {measure} {region}")
            rows.append(dict(
                measure=measure, region=region, latest=[int(r.units[m]) for m in months],
                first=[int(first.get((measure, region, m), r.units[m])) for m in months],
                vintage=[vintages.index(f"{r.vintage[m]:%Y-%m}") for m in months]))
    return dict(months=[f"{m:%Y-%m}" for m in months], vintages=vintages, rows=rows)


def payload(monthly: pd.DataFrame, revisions: pd.DataFrame) -> dict:
    f = ref("funding")
    return dict(plan=ref("plan"), monthly=monthly_payload(monthly, revisions),
                funding=f | dict(bonds=f["bonds"] | dict(rows=rows_of(f["bonds"])),
                                 borrowings=f["borrowings"] | dict(rows=rows_of(f["borrowings"]))))


def checks(fin: pd.DataFrame) -> list[dict]:
    p, f, g = ref("plan"), ref("funding"), "見通しと資金調達"
    b, w, m = f["bonds"], f["borrowings"], f["maturity"]
    bonds, loans = rows_of(b), rows_of(w)
    total = {f"社債 {k}": sum(r[k] for r in bonds) - v for k, v in b["total"].items()}
    total |= {f"借入金等 {k}": sum(r[k] for r in loans) - v for k, v in w["total"].items()}
    # 社債明細の行と、年限別の返済予定額。2つの注記は別々に作られている
    due = {k: sum(v[i] for v in m["rows"].values()) - m["total"][i] for i, k in enumerate(m["buckets"])}
    due |= {"社債": sum(m["rows"]["社債"]) - b["total"]["closing"],
            "社債以外": sum(sum(v) for k, v in m["rows"].items() if k != "社債") - w["total"]["closing"]}
    q = f["liquidity"]
    deck = {"第三者借入の合計": (b["total"]["closing"] + w["total"]["closing"]) / 100 - q["auto_debt"] - q["finance_debt"]}
    fy = fin[(fin.segment == "連結") & (fin.period == "FY")].set_index(["metric", "fiscal_year"]).value
    auto = fin[(fin.segment == "自動車事業") & (fin.period == "FY")].set_index(["metric", "fiscal_year"]).value
    cash = {"ネットキャッシュ": q["auto_net_cash"] - auto["net_cash", 2025] / 100,
            "ネットキャッシュ（前期）": q["auto_net_cash_prior"] - auto["net_cash", 2024] / 100,
            "手元資金": q["auto_cash"] - auto["cash", 2025] / 100}
    plan, wf = p["forecast_fy2026"], ref("waterfall")["fy2026plan"]
    h1 = ref("facts")["fy2026_h1"]
    same = {"増減分析 営業利益": plan["operating_profit"] - wf["end"]["value"],
            "起点 = 2025年度実績": wf["start"]["value"] - fy["operating_profit", 2025] / 100}
    same |= {f"第2四半期決算 {jp}": plan[k] - h1["forecast"][k] for k, jp in BASE.items()}
    return [
        result(g, "社債・借入金等の明細の合計 = 合計欄", pd.Series(total), 0),
        result(g, "年限別の返済予定額 = 社債・借入金等の残高", pd.Series(due), 1),
        result(g, "社債 + 借入金等 = 決算報告の第三者借入（億円）", pd.Series(deck), 1),
        result(g, "自動車事業の手元資金・ネットキャッシュ: 決算報告 = IR Excel（億円）", pd.Series(cash), 1),
        result(g, "2026年度見通し: 決算報告 = 第2四半期決算短信（億円）", pd.Series(same), 1),
    ]
