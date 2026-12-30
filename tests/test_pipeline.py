import duckdb
import numpy as np
import pandas as pd
import pytest

from pipeline import capital, causal, plan, validate
from pipeline.cockpit import cells
from pipeline.extract_ir import SHEET
from pipeline.extract_monthly import latest, split_row
from pipeline.paths import CURATED, RAW_IR


def test_split_row_reads_current_and_prior():
    assert split_row("     U.S. Total          74,201             74,444        -0.3%     562,727") == ("US", [74201, 74444])
    assert split_row("   China*1               57,359   47,102   +21.8%") == ("China", [57359, 47102])


def test_split_row_treats_dash_as_zero_and_ignores_percent():
    assert split_row("       Rogue PHEV          309                0              -        1,911") == ("Rogue PHEV", [309, 0])
    assert split_row("       Maxima                -               51             -") == ("Maxima", [0, 51])
    assert split_row("              *1") is None


def test_split_row_keeps_negative_units():
    """2022年6月の GT-R は返品超過で -1 台。落とすと車種別合計が米国計と合わなくなる。"""
    assert split_row("       GT-R               -1              20     -105.0%          25") == ("GT-R", [-1, 20])
    assert split_row("     Titan          60         1,736        -96.5%") == ("Titan", [60, 1736])


def test_latest_uses_one_source_per_month_to_avoid_double_count():
    """後の資料で廃止された区分（スペイン）が古い資料から残らないこと。"""
    df = pd.DataFrame([
        dict(month=1, region="Spain", units=5, vintage=1, source="a.xlsx"),
        dict(month=1, region="Others", units=10, vintage=1, source="a.xlsx"),
        dict(month=1, region="Others", units=15, vintage=2, source="b.pdf")])
    out = latest(df, ["month"], "region")
    assert out[["region", "units"]].values.tolist() == [["Others", 15]]


def make_series(effect: float, seed: int = 0) -> tuple[pd.Series, pd.Series]:
    idx = pd.period_range("2016-04", "2026-11", freq="M")
    rng = np.random.default_rng(seed)
    season = np.array([0.1 * np.sin(2 * np.pi * p.month / 12) for p in idx])
    common = np.cumsum(rng.normal(0, 0.01, len(idx)))
    treated = 10 + season + common + rng.normal(0, 0.03, len(idx)) + effect * (idx >= causal.T0)
    control = 11 + 2 * season + common + rng.normal(0, 0.03, len(idx))
    return pd.Series(np.exp(treated), idx), pd.Series(np.exp(control), idx)


def test_did_recovers_known_effect():
    treated, control = make_series(np.log(0.7))
    est = causal.window_effect(treated, control, causal.T0, 0, 6)
    assert causal.pct(est) == pytest.approx(-0.3, abs=0.04)
    null = causal.placebo(treated, control, 0, 6).effect.to_numpy()
    assert causal.p_value(est, null) < 0.05


def test_did_does_not_reject_when_no_effect():
    ps = []
    for seed in range(20):
        treated, control = make_series(0.0, seed)
        null = causal.placebo(treated, control, 0, 6).effect.to_numpy()
        ps.append(causal.p_value(causal.window_effect(treated, control, causal.T0, 0, 6), null))
    assert np.mean(np.array(ps) < 0.10) <= 0.25


def test_placebo_never_touches_real_treatment_period():
    treated, control = make_series(np.log(0.5))
    for start, stop in causal.WINDOWS.values():
        t0 = causal.placebo(treated, control, start, stop).t0.max()
        assert t0 + max(stop, 1) - 1 <= causal.LAST_CLEAN


def test_waterfalls_tie_out():
    assert all(c["status"] == "ok" for c in validate.waterfall_checks())


def test_cockpit_tables_tie_out():
    """画面に出す表の検算。発行元の不一致として記録したもの以外は、すべて一致すること。"""
    fin, monthly, exports, markets = (duckdb.read_parquet(str(CURATED / f"{n}.parquet")).df() for n in
                                      ("financials", "monthly", "exports_by_country", "market_volumes"))
    checks = validate.cockpit_checks(fin, monthly, exports, markets)
    assert [c["check_name"] for c in checks if c["status"] == "error"] == []
    assert [c["detail"] for c in checks if c["status"] == "issuer_error"] == ["2024年度 日本: 差 -2"]


def test_cells_joins_merged_rows():
    src = pd.Series(["a_799.xlsx Global Production Volume!U11 + a_799.xlsx Global Production Volume!U12", "b.xlsx Y46"])
    assert cells(src).tolist() == ["U11・U12", "Y46"]


@pytest.fixture(scope="module")
def roic():
    fin = duckdb.read_parquet(str(CURATED / "financials.parquet")).df()
    with pytest.MonkeyPatch.context() as mp:
        # 原本のExcelは再配布していない。無い環境（CIなど）では、抽出済みの国別台数を使う
        if not (RAW_IR / SHEET).exists():
            vol = duckdb.sql(f"SELECT country, region, units, cell FROM '{CURATED}/wacc_countries.parquet'").df()
            mp.setattr(capital, "volumes", lambda: vol)
        model = capital.Model(fin)
        out = model.run()
        return model, out, capital.checks(model, out, fin)


def test_capital_inputs_tie_out(roic):
    _, _, checks = roic
    assert [c["check_name"] for c in checks if c["status"] == "error"] == []


def test_share_price_is_solved_from_total_shareholder_return(roic):
    """有価証券報告書だけから逆算した株価が、株価サイトの333円と合うこと。"""
    share = roic[1]["share"]
    assert share["price"] == pytest.approx(333, abs=0.5)
    assert share["market_cap"] == pytest.approx(share["price"] * share["shares"] / 1e6)
    assert 299.0 <= share["price"] <= 466.0  # 2025年度の最安値と最高値


def test_wacc_formula_by_hand():
    """負債と株主資本が同額、税率30%。β = 1 × (1 + 0.7) = 1.7、Ke = 2 + 1.7 × 5 = 10.5%。"""
    w = capital.wacc(rf=0.02, erp=0.05, beta_u=1.0, d_e=1.0, kd=0.04, tax=0.3)
    assert (w["beta"], w["ke"], w["wacc"]) == pytest.approx((1.7, 0.105, 0.5 * 0.105 + 0.5 * 0.04 * 0.7))


def test_loss_gets_no_tax_relief():
    assert capital.after_tax(-100, 0.3) == -100
    assert capital.after_tax(100, 0.3) == pytest.approx(70)


def test_segment_roic(roic):
    seg = {(r["name"], r["fy"]): r for r in roic[1]["segments"]}
    auto = seg["自動車", 2025]
    assert auto["roic"] == pytest.approx(-239937 / ((4384580 + 4404263) / 2))
    assert auto["eva"] == pytest.approx(auto["nopat"] - auto["wacc"] * auto["capital"])
    # 連結の投下資本は2事業の合計。貸付金の相殺で二重にならないこと
    assert seg["連結", 2025]["closing"] == auto["closing"] + seg["販売金融", 2025]["closing"]
    assert seg["自動車", 2024]["wacc"] is None  # 前期末の市場の値を集めていない


def test_us_wacc_is_close_to_the_rate_the_company_used(roic):
    """北米の減損テストで会社が使った割引率 10.23% と、独立に計算した米国のWACCを比べる。"""
    i = roic[1]["inputs"]
    assert i["us_wacc"] * 100 == pytest.approx(i["company_rate"]["value"], abs=0.5)


def test_overseas_finance_interest_adds_up(roic):
    """国別に割り振った海外の支払利息が、セグメントの開示値から日本の分を引いた額に戻ること。"""
    model, out, _ = roic
    total = model.c["segments"]["interest_in_cogs"]["2025"]["finance"]
    japan, *overseas = out["finance"]
    share = sum(r["capital"] for r in overseas) * out["finance_method"]["d_v"] * out["finance_method"]["rate"]
    assert sum(r["interest"] for r in overseas) == pytest.approx(share)
    assert japan["interest"] + share < total  # 国別に開示の無い会社の分が残る


def test_country_table_covers_every_listed_country_once(roic):
    rows = roic[1]["countries"]
    assert len({r["country"] for r in rows}) == len(rows) == 30
    assert all(0.05 < r["wacc_usd"] < 0.30 for r in rows)
    # 国別の自動車の損益は未開示。日本だけは地域と国が同じなので値を持つ
    assert [r["country"] for r in rows if r["auto_roic"] is not None] == ["日本"]


def table(name: str) -> pd.DataFrame:
    return duckdb.sql(f"SELECT * FROM '{CURATED / name}.parquet'").df()


def test_plan_checks_pass_and_catch_a_transcription_error(monkeypatch):
    """社債や見通しの転記を1か所間違えると、検算で止まること。"""
    fin = table("financials")
    assert [c["check_name"] for c in plan.checks(fin) if c["status"] != "ok"] == []
    refs = {k: plan.ref(k) for k in ("plan", "funding", "waterfall", "facts")}
    refs["funding"]["bonds"]["rows"][2][5] += 1000  # ユーロ建て社債の期末残高
    monkeypatch.setattr(plan, "ref", refs.__getitem__)
    failed = {c["check_name"] for c in plan.checks(fin) if c["status"] != "ok"}
    assert "社債・借入金等の明細の合計 = 合計欄" in failed


def test_monthly_payload_has_one_value_per_month_and_keeps_the_first_release():
    out = plan.monthly_payload(table("monthly"), table("monthly_revisions"))
    assert len(out["months"]) == len(set(out["months"])) and out["months"][0] == "2024-04"
    assert all(len(r[k]) == len(out["months"]) for r in out["rows"] for k in ("latest", "first", "vintage"))
    # 改定された月が残っていること。速報と確定を同じ値にしてしまうと、差が消える
    assert any(a != b for r in out["rows"] for a, b in zip(r["latest"], r["first"], strict=True))
