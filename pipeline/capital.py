"""ROIC と WACC を、事業・地域・国・会社の順に細かく計算する。金額は百万円、率は小数。

ROIC の分母は2通り。
  capital    有利子負債 + 純資産。事業別と会社別に使う（自動車事業は、販売金融への貸付金を差し引いた開示値）
  operating  有形固定資産 + 売上債権 + 棚卸資産 − 仕入債務。地域に分けられるのはこの範囲だけ
赤字の事業には税の軽減を見込まない。WACC は2026年3月末の市場の値で計算し、2025年度の ROIC とだけ比べる。
"""

import openpyxl
import pandas as pd

from pipeline.extract_ir import SHEET
from pipeline.paths import RAW_IR
from pipeline.validate import ref, result

FY, PREV = "2025", "2024"
AUTO, FIN = 0, 1
REGIONS = ["日本", "北米", "欧州", "アジア", "その他"]
DEBT = ("short_debt", "lease_current", "bonds", "long_debt", "lease_fixed")
# 台数データシート「Global Retail Volume Detail」の行と国
VOLUME_ROWS = {
    "日本": {56: "日本"},
    "北米": {7: "米国", 10: "カナダ", 9: "メキシコ"},
    "欧州": {
        13: "英国",
        14: "ドイツ",
        15: "スペイン",
        16: "イタリア",
        17: "フランス",
        18: "オランダ",
        19: "スイス",
        20: "オーストリア",
    },
    "アジア": {
        38: "中国",
        27: "台湾",
        28: "タイ",
        29: "フィリピン",
        30: "マレーシア",
        31: "インドネシア",
        34: "シンガポール",
        35: "香港",
    }
    | {36: "インド"},
    "その他": {
        32: "オーストラリア",
        33: "ニュージーランド",
        40: "サウジアラビア",
        43: "トルコ",
        46: "南アフリカ",
        47: "エジプト",
        50: "チリ",
    }
    | {51: "アルゼンチン", 52: "ブラジル"},
}


def mean(d: dict) -> float:
    return (d[PREV] + d[FY]) / 2


def after_tax(profit: float, tax: float) -> float:
    return profit * (1 - tax) if profit > 0 else profit


def lever(unlevered: float, d_e: float, tax: float) -> float:
    return unlevered * (1 + (1 - tax) * d_e)


def wacc(rf: float, erp: float, beta_u: float, d_e: float, kd: float, tax: float) -> dict:
    """自己資本比率と β を同じ負債比率 d_e でそろえた加重平均資本コスト。"""
    beta, equity = lever(beta_u, d_e, tax), 1 / (1 + d_e)
    ke = rf + beta * erp
    return dict(rf=rf, erp=erp, beta=beta, ke=ke, kd=kd, tax=tax, equity=equity, wacc=equity * ke + (1 - equity) * kd * (1 - tax))


def capital_of(c: dict, i: int, year: str) -> float:
    b = c["segments"]["balance"][year]
    return sum(b[k][i] for k in DEBT) + b["net_assets"][i]


def operating_of(c: dict, year: str) -> float:
    b = c["segments"]["balance"][year]
    return b["ppe"][AUTO] + working_of(c, year)


def working_of(c: dict, year: str) -> float:
    b = c["segments"]["balance"][year]
    return b["receivables"][AUTO] + b["inventories"][AUTO] - b["payables"][AUTO]


def share_price(c: dict) -> dict:
    """株主総利回りの定義式を、2026年3月末の株価について解く。基準になる5年前の株価は、PER × EPS が分かる年度から逆算する。"""
    s, paid, bases, checks = c["share"], 0.0, [], []
    for y, tsr in s["tsr"].items():
        paid += s["dividend"][y]
        if y in s["per_eps"]:
            per, eps, _ = s["per_eps"][y]
            bases.append((per * eps + paid) / (tsr / 100))
            checks.append((y, per * eps, paid, tsr / 100))
    base = sum(bases) / len(bases)
    price = s["tsr"][FY] / 100 * base - paid
    shares, equity = s["issued"] - s["treasury"], c["segments"]["shareholders_equity"][FY]
    cap = price * shares / 1e6
    fin = c["segments"]["balance"][FY]["net_assets"][FIN] - c["segments"]["minority_in_finance"][FY]
    return dict(
        price=price,
        base=base,
        dividends=paid,
        tsr=s["tsr"][FY] / 100,
        shares=shares,
        market_cap=cap,
        pbr=cap / equity,
        equity=equity,
        finance_equity=fin,
        checks=[dict(fy=int(y), per_eps=p, from_tsr=t * base - d) for y, p, d, t in checks],
    )


def volumes() -> pd.DataFrame:
    wb = openpyxl.load_workbook(RAW_IR / SHEET, data_only=True)
    ws = wb["Global Retail Volume Detail"]
    # 右端は前年差と前年比なので、その手前が通期の台数
    col = next(c for c in range(ws.max_column, 0, -1) if isinstance(ws.cell(56, c).value, (int, float))) - 2
    return pd.DataFrame(
        [
            dict(country=n, region=r, units=int(ws.cell(i, col).value), cell=ws.cell(i, col).coordinate)
            for r, rows in VOLUME_ROWS.items()
            for i, n in rows.items()
        ]
    )


def weights(vol: pd.DataFrame, region: str) -> dict[str, float]:
    """地域内の国の重み（小売台数）。中国は合弁会社（持分法）の台数が大半なので、連結事業の重みからは外す。"""
    v = vol[(vol.region == region) & (vol.country != "中国")].set_index("country").units
    return (v / v.sum()).to_dict()


class Model:
    """出典ファイルの値から、各表を組み立てる。"""

    def __init__(self, fin: pd.DataFrame):
        self.c = c = ref("capital")
        self.vol = volumes()
        self.share = share_price(c)
        self.tax = c["statutory_tax"]["value"] / 100
        self.spread = c["credit"]["spread"] / 100
        self.risk = {k: {m: v[m] / 100 for m in ("spread", "erp", "tax")} for k, v in c["country_risk"]["values"].items()}
        self.risk["日本"]["tax"] = self.tax  # 日本は日産の法定実効税率を使う
        self.bond = {k: v[0] / 100 for k, v in c["rates"]["government_bond_10y"].items()}
        self.rf_usd = self.bond["米国"] - self.risk["米国"]["spread"]
        auto_debt = (
            capital_of(c, AUTO, FY) - c["segments"]["balance"][FY]["net_assets"][AUTO] + c["segments"]["loans_to_finance"][FY]
        )
        self.auto_debt, self.auto_de = auto_debt, auto_debt / self.share["market_cap"]
        self.usdjpy = fin[(fin.metric == "usdjpy_ytd") & (fin.period == "FY")].set_index("fiscal_year").value.to_dict()
        ext = fin[fin.segment.str.startswith("所在地:") & (fin.metric == "net_sales") & (fin.period == "FY")]
        ext = ext.assign(region=ext.segment.str.split(":").str[1])
        self.location_sales = {str(y): g.set_index("region").value.to_dict() for y, g in ext.groupby("fiscal_year")}

    # --- WACC -----------------------------------------------------------------
    def rf_local(self, country: str) -> float:
        return self.bond[country] - self.risk[country]["spread"]

    def auto_wacc(self, country: str, rf: float) -> dict:
        r = self.risk[country]
        return wacc(rf, r["erp"], self.c["beta"]["auto"]["unlevered"], self.auto_de, rf + r["spread"] + self.spread, r["tax"])

    def auto_wacc_mix(self, w: dict[str, float], rf: float, tax: float | None = None, **over) -> dict:
        """国の重み w で平均したリスクと税率を使う WACC。over で前提を1つずつ差し替える。"""
        avg = {m: sum(self.risk[k][m] * x for k, x in w.items()) for m in ("spread", "erp", "tax")}
        kd = rf + over.get("sovereign", avg["spread"]) + over.get("spread", self.spread)
        return wacc(
            rf,
            avg["erp"],
            over.get("beta", self.c["beta"]["auto"]["unlevered"]),
            over.get("d_e", self.auto_de),
            kd,
            avg["tax"] if tax is None else tax,
        )

    def sales_weights(self) -> dict[str, float]:
        sales = ref("segments")["customer_sales"]["values"][FY]
        out: dict[str, float] = {}
        for region in REGIONS:
            for k, x in weights(self.vol, region).items():
                out[k] = x * sales[region] / sales["合計"]
        return out

    def auto_cases(self) -> list[dict]:
        w, jp, c = self.sales_weights(), self.risk["日本"]["spread"], self.c
        yen = dict(w=w, rf=self.rf_local("日本"), tax=self.tax, sovereign=jp)
        cases = [
            ("基準（円建て・日産の時価の資本構成）", {}),
            ("資本構成を業種平均（負債 ÷ 株主資本 19.7%）にする", dict(d_e=c["beta"]["auto"]["d_e"] / 100)),
            ("βを自動車部品の業種平均（1.02）にする", dict(beta=c["beta"]["auto_parts"]["unlevered"])),
            ("社債の上乗せ金利を1ポイント下げる", dict(spread=self.spread - 0.01)),
            ("社債の上乗せ金利を1ポイント上げる", dict(spread=self.spread + 0.01)),
        ]
        out = [dict(name=n, **self.auto_wacc_mix(**yen, **o)) for n, o in cases]
        return out + [dict(name="金利を米ドル建てにする", **self.auto_wacc_mix(w, self.rf_usd, self.tax))]

    # --- 販売金融 --------------------------------------------------------------
    def finance(self) -> tuple[list[dict], dict, dict]:
        c, seg = self.c, self.c["segments"]
        ic = {y: capital_of(c, FIN, y) for y in (PREV, FY)}
        ratio = {y: ic[y] / seg["balance"][y]["assets"][FIN] for y in ic}
        debt = {y: ic[y] - seg["balance"][y]["net_assets"][FIN] for y in ic}
        d_v = mean(debt) / mean(ic)
        nfs = c["companies"][0]
        rows, usd = [], self.usdjpy[int(FY)]
        for r in c["finance_companies"]["rows"]:
            if r["country"] == "日本":
                continue
            fx = {y: self.usdjpy[int(y)] / (1 if r["currency"] == "USD" else c["fx"][r["currency"]][y]) for y in (PREV, FY)}
            local = mean({y: r["assets"][y] * ratio[y] for y in ratio})
            rows.append(
                dict(
                    country=r["country"],
                    company=r["company"],
                    currency=r["currency"],
                    op_local=r["op"][FY],
                    assets_local=r["assets"][FY],
                    op=r["op"][FY] * fx[FY],
                    op_prev=r["op"][PREV] * fx[PREV],
                    capital=local * fx[FY],
                    d_v=d_v,
                )
            )
        # 海外の支払利息の合計（セグメント計 − 日本）に合うよう、各国の国債利回りへ同じ幅を足す
        rate = (seg["interest_in_cogs"][FY]["finance"] - nfs["interest"][FY]) / (mean(debt) - mean(nfs["debt"]))
        total = sum(r["capital"] for r in rows)
        add = rate - sum(self.bond[r["country"]] * r["capital"] for r in rows) / total
        for r in rows:
            r["kd"] = self.bond[r["country"]] + add
            r["interest"] = r["capital"] * d_v * r["kd"]
        cap = mean({y: nfs["debt"][y] + nfs["net_assets"][y] for y in (PREV, FY)})
        rows.insert(
            0,
            dict(
                country="日本",
                company=nfs["name"],
                currency="JPY",
                op_local=nfs["op"][FY],
                assets_local=None,
                op=nfs["op"][FY],
                op_prev=nfs["op"][PREV],
                capital=cap,
                d_v=mean(nfs["debt"]) / cap,
                kd=nfs["interest"][FY] / mean(nfs["debt"]),
                interest=nfs["interest"][FY],
            ),
        )
        for r in rows:
            k = self.risk[r["country"]]
            w = wacc(
                self.rf_local(r["country"]),
                k["erp"],
                c["beta"]["finance"]["unlevered"],
                r["d_v"] / (1 - r["d_v"]),
                r["kd"],
                k["tax"],
            )
            pre = (r["op"] + r["interest"]) / r["capital"]
            r |= dict(
                roic_pre=pre,
                roic=pre * (1 - k["tax"]),
                wacc=w["wacc"],
                ke=w["ke"],
                beta=w["beta"],
                tax=k["tax"],
                roe=r["op"] * (1 - k["tax"]) / (r["capital"] * (1 - r["d_v"])),
            )
            r["spread"] = r["roic"] - r["wacc"]
            r["eva"] = r["spread"] * r["capital"]
        total = sum(r["capital"] for r in rows)
        avg = {m: sum(r[m] * r["capital"] for r in rows) / total for m in ("ke", "tax")}
        kd = seg["interest_in_cogs"][FY]["finance"] / mean(debt)
        w = dict(ke=avg["ke"], kd=kd, tax=avg["tax"], equity=1 - d_v, wacc=(1 - d_v) * avg["ke"] + d_v * kd * (1 - avg["tax"]))
        # ROIC と WACC が等しくなる β（負債なし）。差が小さいので、前提への弱さとして示す
        beta = c["beta"]["finance"]["unlevered"]
        slope = sum(r["beta"] / beta * self.risk[r["country"]]["erp"] * r["capital"] for r in rows) / total
        roic = (seg["operating_profit"][FY][FIN] + seg["interest_in_cogs"][FY]["finance"]) * (1 - w["tax"]) / mean(ic)
        w |= dict(beta_u=beta, breakeven_beta_u=beta + (roic - w["wacc"]) / (w["equity"] * slope))
        return rows, w, dict(rate=rate, add=add, ratio=mean(ratio), d_v=d_v, usdjpy=usd)

    # --- 事業 ------------------------------------------------------------------
    def segments(self, w_auto: dict, w_fin: dict) -> list[dict]:
        seg, out = self.c["segments"], []
        for y, prev in ((PREV, "2023"), (FY, PREV)):
            now = y == FY
            ics = [(capital_of(self.c, i, prev), capital_of(self.c, i, y)) for i in (AUTO, FIN)]
            op, k = seg["operating_profit"][y], seg["interest_in_cogs"][y]
            nopat = [after_tax(op[AUTO], self.tax), after_tax(op[FIN] + k["finance"], w_fin["tax"])]
            pre = [op[AUTO], op[FIN] + k["finance"]]
            avg = [sum(x) / 2 for x in ics]
            total = dict(
                name="連結",
                op=sum(op),
                interest=k["finance"] + k["elimination"],
                opening=ics[0][0] + ics[1][0],
                closing=ics[0][1] + ics[1][1],
            )
            rows = [
                dict(name=n, op=op[i], interest=k["finance"] if i else 0, opening=ics[i][0], closing=ics[i][1])
                for i, n in ((AUTO, "自動車"), (FIN, "販売金融"))
            ] + [total]
            pre, nopat = pre + [sum(op) + total["interest"]], nopat + [sum(nopat) + k["elimination"]]
            avg.append(sum(avg))
            ws = [w_auto["wacc"], w_fin["wacc"]]
            ws.append(sum(a * w for a, w in zip(avg[:2], ws)) / avg[2])
            for r, p, n, a, w in zip(rows, pre, nopat, avg, ws, strict=True):
                r |= dict(
                    fy=int(y),
                    capital=a,
                    profit=p,
                    nopat=n,
                    roic_pre=p / a,
                    roic=n / a,
                    wacc=w if now else None,
                    spread=n / a - w if now else None,
                    eva=n - w * a if now else None,
                    required=w * a if now else None,
                )
            b, b0 = seg["balance"][y], seg["balance"][prev]
            rows[1]["equity_avg"] = (b["net_assets"][FIN] + b0["net_assets"][FIN]) / 2
            rows[1]["net_income"] = seg["net_income"][y][FIN]
            rows[1]["roe"] = rows[1]["net_income"] / rows[1]["equity_avg"]
            rows[0]["roic_operating"] = op[AUTO] / ((operating_of(self.c, y) + operating_of(self.c, prev)) / 2)
            rows[0]["roic_ex_elimination"] = seg["auto_before_elimination"][y] / avg[AUTO]
            out += rows
        return out

    # --- 地域 ------------------------------------------------------------------
    def region_operating(self, year: str) -> dict[str, dict]:
        """自動車事業の有形固定資産は、販売金融の分を日本（子会社の開示値）と北米（残り）から差し引いて求める。"""
        ppe, b = self.c["ppe_by_location"]["values"][year], self.c["segments"]["balance"][year]
        jp = self.c["companies"][0]["ppe"][year]
        lease = {"日本": jp, "北米": b["ppe"][FIN] - jp}
        sales = {r: self.location_sales[year][r] for r in REGIONS}
        return {
            r: dict(ppe=ppe[r] - lease.get(r, 0), working=working_of(self.c, year) * sales[r] / sum(sales.values()))
            for r in REGIONS
        }

    def regions(self, fin_rows: list[dict]) -> tuple[list[dict], dict]:
        where = {"日本": "日本", "米国": "北米", "カナダ": "北米", "メキシコ": "北米", "中国": "アジア"}
        op, op0 = (self.c["location_operating_profit"]["values"][y] for y in (FY, PREV))
        cap, cap0, out = self.region_operating(FY), self.region_operating(PREV), []
        for r in REGIONS:
            f = [x for x in fin_rows if where[x["country"]] == r]
            auto, auto0 = op[r] - sum(x["op"] for x in f), op0[r] - sum(x["op_prev"] for x in f)
            avg = (sum(cap[r].values()) + sum(cap0[r].values())) / 2
            w = self.auto_wacc_mix(weights(self.vol, r), self.rf_local("日本") if r == "日本" else self.rf_usd)
            nopat = after_tax(auto, w["tax"])
            out.append(
                dict(
                    name=r,
                    op=op[r],
                    finance_op=sum(x["op"] for x in f),
                    finance_known=bool(f),
                    auto_op=auto,
                    auto_op_prev=auto0,
                    ppe=cap[r]["ppe"],
                    working=cap[r]["working"],
                    capital=avg,
                    tax=w["tax"],
                    roic_pre=auto / avg,
                    roic=nopat / avg,
                    wacc=w["wacc"],
                    spread=nopat / avg - w["wacc"],
                    eva=nopat - w["wacc"] * avg,
                    currency="円" if r == "日本" else "米ドル",
                    ppe_ratio=op[r] / mean({y: self.c["ppe_by_location"]["values"][y][r] for y in (PREV, FY)}),
                )
            )
        seg = self.c["segments"]["operating_profit"][FY]
        rest = seg[FIN] - sum(x["op"] for x in fin_rows)
        tie = dict(auto_total=sum(x["auto_op"] for x in out), elimination=op["消去"], finance_rest=rest, auto_segment=seg[AUTO])
        return out, tie

    # --- 国と会社 ---------------------------------------------------------------
    def countries(self, fin_rows: list[dict], regions: list[dict]) -> list[dict]:
        plants = {p["country"]: p for p in self.c["plants"]["rows"]}
        neg, fin = self.c["negative_equity"]["values"], {r["country"]: r for r in fin_rows}
        out = []
        for v in self.vol.itertuples():
            usd = self.auto_wacc(v.country, self.rf_usd)
            local = self.auto_wacc(v.country, self.rf_local(v.country)) if v.country in self.bond else None
            p, f = plants.get(v.country), fin.get(v.country)
            r = self.c["country_risk"]["values"][v.country]
            jp = regions[0] if v.country == "日本" else None
            out.append(
                dict(
                    country=v.country,
                    region=v.region,
                    units=v.units,
                    cell=v.cell,
                    rating=r["rating"],
                    erp=r["erp"] / 100,
                    country_spread=r["spread"] / 100,
                    tax=usd["tax"],
                    ke=usd["ke"],
                    kd=usd["kd"],
                    wacc_usd=usd["wacc"],
                    wacc_local=local and local["wacc"],
                    bond=self.bond.get(v.country),
                    auto_roic=jp and jp["roic"],
                    fin_roic=f and f["roic"],
                    fin_wacc=f and f["wacc"],
                    fin_spread=f and f["spread"],
                    plant=p and p[FY],
                    plant_company=p and p["company"],
                    required=p and mean(p) * usd["wacc"],
                    negative_equity=neg[v.country][1] if v.country in neg else None,
                )
            )
        return out

    def companies(self) -> list[dict]:
        out = []
        for c in self.c["companies"]:
            cap = mean({y: c["debt"][y] + c["net_assets"][y] for y in (PREV, FY)})
            pre = (c["op"][FY] + c["interest"][FY]) / cap
            out.append(
                dict(
                    name=c["name"],
                    country=c["country"],
                    business=c["business"],
                    op=c["op"][FY],
                    interest=c["interest"][FY],
                    capital=cap,
                    roic_pre=pre,
                    roic=after_tax(pre, self.tax),
                    source=c["source"],
                    note=c["note"],
                    roe=c["net_income"][FY] / mean(c["net_assets"]) if c["net_income"] else None,
                )
            )
        n = self.c["north_america_company"]
        out.append(
            dict(
                name=n["name"],
                country=n["country"],
                business="自動車・販売金融",
                op=None,
                interest=None,
                capital=None,
                roic_pre=None,
                roic=None,
                source=n["source"],
                note=n["note"],
                roe=n["net_income"][FY] / mean(n["net_assets"]),
                roa=n["ordinary_income"][FY] / mean(n["total_assets"]),
            )
        )
        return out

    def run(self) -> dict:
        cases = self.auto_cases()
        fin_rows, w_fin, how = self.finance()
        seg = self.segments(cases[0], w_fin)
        regions, tie = self.regions(fin_rows)
        companies = self.companies()
        nfs, jp = fin_rows[0], self.auto_wacc("日本", self.rf_local("日本"))
        for r in companies[:3]:
            r["wacc"] = nfs["wacc"] if r["business"] == "販売金融" else jp["wacc"]
            r["spread"] = r["roic"] - r["wacc"]
        c = self.c
        inputs = dict(
            auto_debt=self.auto_debt,
            auto_de=self.auto_de,
            rf_usd=self.rf_usd,
            credit=c["credit"],
            beta=c["beta"],
            tax=self.tax,
            bonds=c["rates"]["government_bond_10y"],
            company_rate=c["company_discount_rate"],
            us_wacc=self.auto_wacc("米国", self.rf_usd)["wacc"],
        )
        sources = {
            k: c[k]["source"]
            for k in (
                "segments",
                "ppe_by_location",
                "location_operating_profit",
                "finance_companies",
                "plants",
                "negative_equity",
                "share",
                "country_risk",
                "beta",
                "credit",
                "fx",
                "statutory_tax",
            )
        }
        return dict(
            fy=int(FY),
            share=self.share,
            inputs=inputs,
            auto_cases=cases,
            finance_wacc=w_fin,
            finance_method=how,
            segments=seg,
            finance=fin_rows,
            regions=regions,
            region_tie=tie,
            countries=self.countries(fin_rows, regions),
            companies=companies,
            balance={y: c["segments"]["balance"][y] for y in (PREV, FY)},
            sources=sources,
        )


def rounded(x):
    """率は小数6桁、金額は百万円の小数1桁まで。画面ではさらに丸める。"""
    if isinstance(x, dict):
        return {k: rounded(v) for k, v in x.items()}
    if isinstance(x, list):
        return [rounded(v) for v in x]
    return round(x, 1 if abs(x) >= 100 else 6) if isinstance(x, float) else x


def tables(out: dict) -> dict[str, pd.DataFrame]:
    return dict(
        roic_segments=pd.DataFrame(out["segments"]),
        roic_regions=pd.DataFrame(out["regions"]),
        roic_finance=pd.DataFrame(out["finance"]),
        roic_companies=pd.DataFrame(out["companies"]),
        wacc_countries=pd.DataFrame(out["countries"]),
    )


def checks(model: Model, out: dict, fin: pd.DataFrame) -> list[dict]:
    """転記した値を、同じ資料の合計欄と別の資料の両方に突き合わせる。"""
    c, seg, g = model.c, model.c["segments"], "資本効率"
    names, bal = seg["columns"], seg["balance"]
    year = {"2023": "2024年3月末", "2024": "2025年3月末", "2025": "2026年3月末"}
    add = {f"{year[y]} {k}": sum(bal[y][k]) - v for y, con in seg["consolidated"].items() for k, v in con.items()}
    tie = {
        f"{year[y]} {n}": b["assets"][i] - b["liabilities"][i] - b["net_assets"][i]
        for y, b in bal.items()
        for i, n in enumerate(names)
    }
    loan, deck = seg["loans_to_finance"], {"2024": (19476, 61522), "2025": (23767, 65434)}  # 決算報告 p.44、億円
    third = {
        f"{year[y]} {n}": (capital_of(c, i, y) - bal[y]["net_assets"][i] + (loan[y] if i == AUTO else -loan[y])) / 100
        - deck[y][i]
        for y in deck
        for i, n in enumerate(names)
    }
    b = seg["borrowings_schedule_2025"]
    con = seg["consolidated"][FY]
    debt = {
        "借入金等": con["short_debt"]
        - b["bonds_current"]
        + con["lease_current"]
        + con["long_debt"]
        + con["lease_fixed"]
        - b["total"],
        "社債": con["bonds"] + b["bonds_current"] - b["bonds"],
    }
    xl = fin[(fin.metric == "operating_profit") & (fin.period == "FY")].set_index(["segment", "fiscal_year"]).value
    op = {
        f"{y}年度 {r}": v - xl[f"所在地:{r}", int(y)]
        for y, vs in c["location_operating_profit"]["values"].items()
        for r, v in vs.items()
    }
    op |= {f"{y}年度 販売金融": v[FIN] - xl["事業:販売金融", int(y)] for y, v in seg["operating_profit"].items()}
    ppe = {year[y]: sum(v[r] for r in REGIONS) - seg["consolidated"][y]["ppe"] for y, v in c["ppe_by_location"]["values"].items()}
    price = {f"{x['fy'] + 1}年3月末": x["from_tsr"] - x["per_eps"] for x in out["share"]["checks"]}
    t = out["region_tie"]
    region = {"2025年度": t["auto_total"] + t["elimination"] - t["finance_rest"] - t["auto_segment"]}
    nfs = {f"{y}年度": c["companies"][0]["op"][y] / 100 - v for y, v in c["finance_companies"]["rows"][0]["op"].items()}
    sup, m = (
        ref("segments")["balance_sheet_fy2025"],
        dict(現金及び預金="cash", 受取手形及び売掛金="receivables", 棚卸資産="inventories", 有形固定資産="ppe"),
    )
    pdf = {f"{k} {n}": sup["assets"][k][i] - bal[FY][v][i] / 100 for k, v in m.items() for i, n in enumerate(names)}
    pdf |= {f"負債合計 {n}": sup["total_liabilities"][i] - bal[FY]["liabilities"][i] / 100 for i, n in enumerate(names)}
    total = {f"資産合計 {n}": sup["total_assets"][i] - bal[FY]["assets"][i] / 100 for i, n in enumerate(names)}
    row = [
        (f"事業別貸借対照表: {names[0]} + {names[1]} = 連結", add, 0),
        ("事業別の資産合計 = 負債合計 + 純資産合計", tie, 0),
        ("第三者借入: 有価証券報告書 = 決算報告（億円）", third, 1),
        ("有利子負債: 貸借対照表 = 借入金等明細表・社債明細表", debt, 0),
        ("営業利益: 有価証券報告書 = IR Excel", op, 1),
        ("所在地別の有形固定資産の合計 = 連結", ppe, 0),
        ("株価: 株主総利回りからの逆算 = PER × EPS（円）", price, 1),
        ("地域別に分けた自動車事業の損益の合計 = 開示値", region, 1),
        ("日産フィナンシャルサービスの営業利益: 有価証券報告書 = 決算報告（億円）", nfs, 1),
        ("事業別の残高: 有価証券報告書 = BS補足情報（億円）", pdf, 1),
    ]
    res = [result(g, n, pd.Series(d), tol) for n, d, tol in row]
    note = (
        "BS補足情報だけ、販売金融の資産合計が549億円少なく、自動車が同額多い。決算報告 p.31 の107,268億円と一致する"
        "有価証券報告書を採用。ROICの分母は負債と純資産から計算するため影響しない"
    )
    return res + [result(g, "事業別の資産合計: 有価証券報告書 = BS補足情報（億円）", pd.Series(total), 1, note, "issuer_error")]
