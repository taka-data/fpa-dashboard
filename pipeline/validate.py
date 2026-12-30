"""会計・データの整合性検証。不一致は消さず、扱いを添えて公開する。

status: ok（一致）/ issuer_error（発行元資料の誤り。採用値を決めて注記）/ explained（理由が分かっている差）/ error
"""

import json

import pandas as pd

from pipeline.paths import REFERENCE

MONTHLY_PARTS = {
    "sales": ["Japan Total", "US", "Canada", "Mexico", "Europe", "China", "Others"],
    "production": ["Japan", "US", "Mexico", "UK", "Spain", "China", "Others"],
    "exports": ["North America", "Europe", "Middle East", "Others"],
}


def ref(name: str) -> dict:
    return json.loads((REFERENCE / f"{name}.json").read_text(encoding="utf-8"))


# 原本を開いて確認済みの、発行元資料の不一致。ここに無い不一致は error としてビルドを止める
KNOWN_ISSUER = {
    "2025-01": "2026年のExcel推移表だけ「その他」が40,051台で、月次PDFの39,966台より85台多い（合計は同じ）。"
               "世界計の0.03%で、推定への影響は無視できる",
    "2024年度 日本": "2025年1月の日本の生産は、月次PDFで52,112台から52,110台に改定されたが、Excel推移表には"
                 "改定前の値が残っている。コックピットには、改定後の合計と一致するIRデータシートの値を使う",
}


def result(group: str, name: str, diffs: pd.Series, tol: float, note: str = "", status: str | None = None) -> dict:
    bad = diffs[diffs.abs() > tol]
    auto = "ok" if bad.empty else "error"
    detail = "、".join(f"{k}: 差 {v:,.0f}" for k, v in bad.items())
    return dict(category=group, check_name=name, n=len(diffs), failures=len(bad),
                status=status if status and not bad.empty else auto, detail=detail,
                note=note if not bad.empty else "")


def label(ix) -> str:
    fy, period = ix
    return f"{fy}年度{'通期' if period == 'FY' else period}"


def financial_checks(fin: pd.DataFrame) -> list[dict]:
    idx = ["fiscal_year", "period"]
    con = fin[fin.segment == "連結"].pivot(index=idx, columns="metric", values="value")
    out = []
    for name, diff in {
        "売上高 − 売上原価 = 売上総利益": con.net_sales - con.cogs - con.gross_profit,
        "売上総利益 − 販管費 = 営業利益": con.gross_profit - con.sga - con.operating_profit,
        "営業利益 + 営業外損益 = 経常利益": con.operating_profit + con.non_operating - con.ordinary_income,
        "経常利益 + 特別損益 = 税前利益": con.ordinary_income + con.special_items - con.pretax_income,
        "税前利益 − 税 − 非支配株主 = 純利益":
            con.pretax_income - con.income_taxes - con.minority_interest - con.net_income,
    }.items():
        diff.index = diff.index.map(label)
        out.append(result("損益計算書", name, diff, 1))
    for axis in ("所在地", "事業"):
        for metric, jp in (("net_sales", "売上高"), ("operating_profit", "営業利益")):
            seg = fin[fin.segment.str.startswith(axis) & (fin.metric == metric)]
            parts = seg[~seg.segment.str.endswith("合計")].groupby(idx).value.sum()
            total = seg[seg.segment.str.endswith("合計")].set_index(idx).value
            diff = total - parts
            diff.index = diff.index.map(label)
            fix = ref("facts")["tanshin_region_sales_fy2024"]
            parts_ok = parts.get((2024, "FY")) == fix["value"]
            is_known = axis == "所在地" and metric == "net_sales" and parts_ok
            out.append(result("セグメント", f"{axis}別の{jp}の合計 = 合計欄", diff, 1,
                              note="IR Excel の合計欄が300億円過大。内訳の合計は決算短信 p.21 と一致するため内訳側を採用"
                              if is_known else "", status="issuer_error" if is_known else None))
    for metric, jp in (("net_sales", "売上高"), ("operating_profit", "営業利益"), ("net_income", "純利益"),
                       ("rnd", "研究開発費"), ("capex", "設備投資"), ("cf_operating", "営業CF")):
        d = con[metric].unstack("period").dropna()
        diff = d[["Q1", "Q2", "Q3", "Q4"]].sum(axis=1) - d.FY
        diff.index = [f"{y}年度" for y in diff.index]
        out.append(result("四半期と通期", f"{jp}の四半期合計 = 通期", diff, 3))
    return out


def monthly_checks(monthly: pd.DataFrame, models: pd.DataFrame, exports: pd.DataFrame) -> list[dict]:
    out = []
    names = {"sales": "販売", "production": "生産", "exports": "輸出"}
    for m, parts in MONTHLY_PARTS.items():
        p = monthly[monthly.measure == m].pivot(index="month", columns="region", values="units").fillna(0)
        diff = p[parts].sum(axis=1) - p.Total
        diff.index = [f"{d:%Y-%m}" for d in pd.to_datetime(diff.index)]
        bad = set(diff[diff != 0].index)
        known = bool(bad) and m == "sales" and bad <= KNOWN_ISSUER.keys()
        out.append(result("月次台数", f"{names[m]}の地域合計 = 世界計", diff, 0,
                          note="".join(KNOWN_ISSUER[b] for b in sorted(bad)) if known else "",
                          status="issuer_error" if known else None))
    us = monthly[(monthly.measure == "sales") & (monthly.region == "US")].set_index("month").units
    diff = models[~models.is_subtotal].groupby("month").units.sum() - us
    diff.index = [f"{d:%Y-%m}" for d in pd.to_datetime(diff.index)]
    out.append(result("月次台数", "米国の車種別合計 = 米国計", diff, 0))
    e = monthly[monthly.measure == "exports"].copy()
    ts = pd.PeriodIndex(pd.to_datetime(e.month), freq="Q-MAR")
    e["key"] = [f"{p.qyear - 1}年度Q{p.quarter}" for p in ts]
    q = e[e.region == "Total"].groupby("key").units.sum()
    s = exports[(exports.area == "Grand Total") & (exports.period != "FY")]
    s = s.set_index(s.fiscal_year.astype(str) + "年度" + s.period).units
    out.append(result("資料間の突合", "月次輸出の四半期合計 = IRデータシート", (q.reindex(s.index) - s), 0))
    return out


def waterfall_checks() -> list[dict]:
    out = []
    for w in ref("waterfall").values():
        total = w["start"]["value"] + sum(d["value"] for d in w["drivers"]) - w["end"]["value"]
        diffs = {"合計": total} | {d["name"]: d["value"] - sum(c["value"] for c in d["children"])
                                  for d in w["drivers"] if d["children"]}
        out.append(result("増減分析", f"{w['title']} の要因合計", pd.Series(diffs), 1))
    sp = ref("sales_performance")
    diffs = {}
    for part, cols in (("volume", ["volume", "mix", "incentive_volume"]), ("price", ["incentive_price", "other"])):
        rows = {r["region"]: r for r in sp[part]}
        for name, r in rows.items():
            diffs[f"{part}:{name}"] = r["total"] - sum(r[c] for c in cols)
        for c in cols:
            diffs[f"{part}:{c}"] = rows["合計"][c] - sum(r[c] for n, r in rows.items() if n != "合計")
    out.append(result("増減分析", "販売パフォーマンスの地域別・要因別", pd.Series(diffs), 2))
    return out


def cockpit_checks(fin: pd.DataFrame, monthly: pd.DataFrame, exports: pd.DataFrame, markets: pd.DataFrame) -> list[dict]:
    """コックピット画面で使う表の検算。転記した値は、別の資料の値と突き合わせる。"""
    out, sg = [], ref("segments")
    fy = fin[fin.period == "FY"].set_index(["segment", "metric", "fiscal_year"]).value
    cust, diffs = sg["customer_sales"]["values"], {}
    for y, v in cust.items():
        diffs[f"{y}年度 地域の合計"] = sum(v[k] for k in ("日本", "北米", "欧州", "アジア", "その他")) - v["合計"]
        diffs[f"{y}年度 連結売上高"] = v["合計"] - fy["連結", "net_sales", int(y)]
    out.append(result("コックピット", "顧客所在地別の売上高の合計 = 連結売上高", pd.Series(diffs), 0))
    diffs = {f"{y}年度": v - fy["事業:自動車", "operating_profit", int(y)] - fy["事業:消去", "operating_profit", int(y)]
             for y, v in sg["auto_operating_profit"]["values"].items()}
    out.append(result("コックピット", "自動車事業及び消去の営業利益 = 自動車 + 消去", pd.Series(diffs), 1))
    bs, diffs = sg["balance_sheet_fy2025"], {}
    for part, total in (("assets", "total_assets"), ("liabilities", "total_liabilities")):
        for i, col in enumerate(bs["columns"]):
            diffs[f"{total} {col}"] = sum(v[i] for v in bs[part].values()) - bs[total][i]
        diffs |= {k: v[0] + v[1] - v[2] for k, v in bs[part].items()}
    out.append(result("コックピット", "事業別貸借対照表の内訳の合計", pd.Series(diffs), 3))
    s = markets[markets.measure == "consolidated_sales"]
    s = s.pivot(index=["fiscal_year", "period"], columns="market", values="units")
    a = s[["日本", "北米", "欧州", "アジア", "その他"]].sum(axis=1) - s["合計"]
    b = s[["米国", "カナダ", "メキシコ"]].sum(axis=1) - s["北米"]
    a.index, b.index = [f"{label(i)} 合計" for i in a.index], [f"{label(i)} 北米" for i in b.index]
    out.append(result("コックピット", "仕向地別の連結売上台数の合計", pd.concat([a, b]), 0))
    prod = monthly[monthly.measure == "production"]
    prod = prod.assign(fiscal_year=pd.PeriodIndex(pd.to_datetime(prod.month), freq="Y-MAR").year - 1)
    m = prod.groupby(["region", "fiscal_year"]).units.sum()
    p = markets[(markets.measure == "production") & (markets.period == "FY")]
    en = {"日本": "Japan", "米国": "US", "メキシコ": "Mexico", "英国": "UK"}
    diff = pd.Series({f"{r.fiscal_year}年度 {r.market}": r.units - m[en[r.market], r.fiscal_year] for r in p.itertuples()})
    bad = set(diff[diff != 0].index)
    known = bool(bad) and bad <= KNOWN_ISSUER.keys()
    out.append(result("コックピット", "生産台数: IRデータシート = 月次実績の合計", diff, 0,
                      note="".join(KNOWN_ISSUER[b] for b in sorted(bad)) if known else "",
                      status="issuer_error" if known else None))
    e = exports[~exports.is_total | (exports.area == "Africa & Others")].groupby(["fiscal_year", "period"]).units.sum()
    diff = e - exports[exports.area == "Grand Total"].set_index(["fiscal_year", "period"]).units
    diff.index = diff.index.map(label)
    out.append(result("コックピット", "国別の輸出台数の合計 = 総計", diff, 0))
    return out


def run(fin, monthly, models, exports, markets) -> pd.DataFrame:
    checks = (financial_checks(fin) + cockpit_checks(fin, monthly, exports, markets)
              + monthly_checks(monthly, models, exports) + waterfall_checks())
    return pd.DataFrame(checks)
