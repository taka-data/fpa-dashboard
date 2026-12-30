"""米国の自動車関税が日産に与えた影響の推定（差の差分析＋時点プラセボ検定）。

推定量
  1. 各系列の対数をとり、同じ暦月の基準期間（予告期の前の24か月）の平均との差をとる（季節性の除去）
  2. 処置系列の差 − 比較系列の差 = 効果（対数差）
検定
  関税が無かった過去の月を「実施月」とみなして同じ計算を繰り返し、その分布の中で
  実際の推定値がどれだけ極端かを見る。処置を受けた系列が1本しかなく、通常の標準誤差は使えない。
前提が崩れる兆候は隠さずに出す
  予告期（実施前3か月）に既に差があれば、関税以外の要因が混ざっている。
"""

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

T0 = pd.Period("2025-04", "M")  # 25% の適用開始は 2025-04-03
LEAD, BASE_YEARS = 3, 2
# 15% への引下げは 2025-09-16。月次では 9 月を 25% 期に含める
WINDOWS = {"anticipation": (-LEAD, 0), "tariff25": (0, 6), "tariff15": (6, 20)}
LAST_CLEAN = pd.Period("2024-12", "M")
COVID = (pd.Period("2020-02", "M"), pd.Period("2022-12", "M"))


@dataclass(frozen=True)
class Design:
    key: str
    measure: str
    treated: tuple[str, ...]
    controls: tuple[str, ...]
    robustness: dict[str, tuple[str, ...]] = field(default_factory=dict)


DESIGNS = [
    # 中東と「その他」は 2023-04 に区分が組み替えられているため、必ず合算して使う
    Design("exports_na", "exports", ("North America",), ("Europe", "Middle East", "Others"),
           {"欧州を除く": ("Middle East", "Others")}),
    # 日本（内需不振）と中国（NEV 競争）は固有の要因が大きいので比較から外す
    Design("sales_us", "sales", ("US",), ("Canada", "Mexico", "Europe", "Others"),
           {"カナダ・メキシコのみ": ("Canada", "Mexico"), "欧州・その他のみ": ("Europe", "Others")}),
]


def series(monthly: pd.DataFrame, measure: str, regions: tuple[str, ...]) -> pd.Series:
    d = monthly[(monthly.measure == measure) & monthly.region.isin(regions)]
    s = d.groupby("month").units.sum()
    s.index = pd.PeriodIndex(pd.to_datetime(s.index), freq="M")
    return s.sort_index()


def seasonal_gap(y: pd.Series, t0: pd.Period, t: pd.Period) -> float:
    """対数値 y の、基準期間（予告期の前 24 か月）の同じ暦月平均との差。"""
    base_end = t0 - LEAD - 1
    base = [p for p in pd.period_range(end=base_end, periods=12 * BASE_YEARS, freq="M") if p.month == t.month]
    return float(y[t] - np.mean([y[p] for p in base]))


def effect_path(treated: pd.Series, control: pd.Series, t0: pd.Period, start: int, stop: int) -> pd.DataFrame:
    yt, yc = np.log(treated), np.log(control)
    rows = []
    for k in range(start, stop):
        t = t0 + k
        a, b = seasonal_gap(yt, t0, t), seasonal_gap(yc, t0, t)
        rows.append(dict(month=t, treated_gap=a, control_gap=b, effect=a - b))
    return pd.DataFrame(rows)


def window_effect(treated: pd.Series, control: pd.Series, t0: pd.Period, start: int, stop: int) -> float:
    return float(effect_path(treated, control, t0, start, stop).effect.mean())


def placebo(treated: pd.Series, control: pd.Series, start: int, stop: int,
            skip: tuple[pd.Period, pd.Period] | None = None) -> pd.DataFrame:
    """偽の実施月ごとの推定値。基準期間と評価期間の両方が実際の関税期にかからない月だけを使う。"""
    first = max(treated.index.min(), control.index.min()) + 12 * BASE_YEARS + LEAD
    rows = []
    for t0 in pd.period_range(first, LAST_CLEAN - (max(stop, 1) - 1), freq="M"):
        if skip and t0 + start <= skip[1] and t0 + stop - 1 >= skip[0]:
            continue
        rows.append(dict(t0=t0, effect=window_effect(treated, control, t0, start, stop)))
    return pd.DataFrame(rows)


def p_value(estimate: float, null: np.ndarray) -> float:
    return float((np.sum(np.abs(null) >= abs(estimate)) + 1) / (len(null) + 1))


def pct(x: float) -> float:
    return float(np.exp(x) - 1)


def run(monthly: pd.DataFrame) -> dict[str, pd.DataFrame]:
    summary, paths, nulls = [], [], []
    for d in DESIGNS:
        treated = series(monthly, d.measure, d.treated)
        horizon = min(WINDOWS["tariff15"][1], (treated.index.max() - T0).n + 1)
        specs = {"主分析": d.controls, **d.robustness}
        for spec, regions in specs.items():
            control = series(monthly, d.measure, regions)
            for window, (a, b) in WINDOWS.items():
                b = min(b, horizon)
                est = window_effect(treated, control, T0, a, b)
                null = placebo(treated, control, a, b).effect.to_numpy()
                calm = placebo(treated, control, a, b, skip=COVID).effect.to_numpy()
                q05, q95 = np.quantile(null, [0.05, 0.95])
                summary.append(dict(
                    design=d.key, spec=spec, window=window, effect=pct(est),
                    ci_low=pct(est - q95), ci_high=pct(est - q05),
                    p_value=p_value(est, null), n_placebo=len(null),
                    p_value_ex_covid=p_value(est, calm) if len(calm) >= 10 else None,
                    n_placebo_ex_covid=len(calm)))
                if spec == "主分析":
                    nulls += [dict(design=d.key, window=window, t0=str(x.t0), effect=pct(x.effect))
                              for x in placebo(treated, control, a, b).itertuples()]
            if spec == "主分析":
                path = effect_path(treated, control, T0, -24, horizon)
                path["counterfactual"] = [treated[r.month] / np.exp(r.effect) for r in path.itertuples()]
                path["actual"] = [treated[m] for m in path.month]
                paths.append(path.assign(design=d.key, month=path.month.astype(str)))
    return {"causal_summary": pd.DataFrame(summary), "causal_path": pd.concat(paths, ignore_index=True),
            "causal_placebo": pd.DataFrame(nulls)}


if __name__ == "__main__":
    from pipeline.extract_monthly import extract

    out = run(extract()[0])
    print(out["causal_summary"].round(3).to_string())
    p = out["causal_path"]
    print(p[p.month >= "2024-10"].round(2).to_string())
