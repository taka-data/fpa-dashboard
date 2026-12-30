"""月次の販売・生産・輸出と、米国の車種別販売を抽出する。

同じ月の数値は複数の資料に載り、後から改定される。資料の発行年月を vintage として残し、
最新の vintage を採用する。改定の幅は monthly_revisions で追える。
"""

import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path

import openpyxl
import pandas as pd

from pipeline.paths import RAW_MONTHLY, TXT

SECTIONS = {
    "sales": re.compile(r"^\s*1\.\s*Retail Sales by Region"),
    "production": re.compile(r"^\s*2\.\s*(Global )?Production by Country"),
    "exports": re.compile(r"^\s*3\.\s*Vehicle Exports from Japan"),
}
# 資料ごとの表記ゆれを統一名に寄せる
ALIASES = {
    "Registered Vehicles": "Japan Registered", "Japan Reg.": "Japan Registered",
    "Mini Vehicles": "Japan Mini", "Japan Mini.": "Japan Mini",
    "Nissan Division": "US Nissan", "Nissan Brand": "US Nissan", "US Nissan": "US Nissan",
    "Infiniti Division": "US Infiniti", "Infiniti Brand": "US Infiniti", "US Infiniti": "US Infiniti",
    "U.S. Total": "US", "US Total": "US", "U.S.": "US", "U.K.": "UK",
    "Global Retail Sales": "Total", "Global Production": "Total", "Global Total": "Total",
}
REGIONS = {
    "sales": ["Japan Registered", "Japan Mini", "Japan Total", "US Nissan", "US Infiniti", "US", "Canada",
              "Mexico", "Europe", "China", "Others", "Overseas Total", "Total"],
    "production": ["Japan", "US", "Mexico", "UK", "Spain", "China", "Others", "Overseas Total", "Total"],
    "exports": ["North America", "Europe", "Middle East", "Others", "Total"],
}
MODEL_SUBTOTALS = r"Total|Grand"
# 返品超過で「-1」台のようなマイナスもある。「-」単独はゼロ、% と小数は対象外
NUM = re.compile(r"(?<![\d.,%*\-])(-?\d{1,3}(?:,\d{3})+|-?\d+|-)(?![\d.,%])")


def norm(label: str) -> str:
    label = re.sub(r"\*\s*\d", "", label).strip()
    return ALIASES.get(label, label)


def month_of(path: Path) -> date:
    ym = re.search(r"(\d{6})", path.stem).group(1)
    return date(int(ym[:4]), int(ym[4:]), 1)


def split_row(line: str) -> tuple[str, list[int]] | None:
    """「ラベル  当月  前年同月 …」の行を読む。脚注番号だけの行や見出しは None。"""
    m = re.match(r"^\s*([A-Za-z][A-Za-z0-9 .&/\-*]*?)\s{2,}(.+)$", line)
    if not m:
        return None
    nums = NUM.findall(m.group(2))
    if len(nums) < 2:
        return None
    return norm(m.group(1)), [0 if n == "-" else int(n.replace(",", "")) for n in nums[:2]]


def to_text(pdf: Path) -> str:
    out = TXT / f"{pdf.stem}.txt"
    if not out.exists():
        TXT.mkdir(parents=True, exist_ok=True)
        subprocess.run(["pdftotext", "-layout", str(pdf), str(out)], check=True)
    return out.read_text(encoding="utf-8")


def parse_pdf(pdf: Path) -> tuple[list[dict], list[dict]]:
    this, prior = month_of(pdf), month_of(pdf).replace(year=month_of(pdf).year - 1)
    lines = to_text(pdf).splitlines()
    rows: list[dict] = []
    section = None
    for line in lines:
        hit = next((k for k, rx in SECTIONS.items() if rx.match(line)), None)
        if hit:
            section = hit
            continue
        if section is None:
            continue
        if parsed := split_row(line):
            region, values = parsed
            for month, value in zip((this, prior), values):
                rows.append(dict(measure=section, region=region, month=month, units=value,
                                 vintage=this, source=pdf.name))
            if region == "Total":
                if section == "exports":
                    break
                section = None
    models: list[dict] = []
    end = next((i for i, x in enumerate(lines) if re.match(r"^\s*(USA|U\.S\.) Grand Total", x)), None)
    if end is not None:
        start = max(i for i in range(end) if re.match(r"^\s*Model\b", lines[i]))
        for line in lines[start + 1 : end + 1]:
            if parsed := split_row(line):
                for month, value in zip((this, prior), parsed[1]):
                    models.append(dict(model=parsed[0], month=month, units=value,
                                       vintage=this, source=pdf.name))
    return rows, models


def parse_historical(xlsx: Path) -> list[dict]:
    """Excel の月次推移表（横に月が並ぶ）を読む。シートと開始列は年により異なる。"""
    vintage = month_of(xlsx)
    wb = openpyxl.load_workbook(xlsx, data_only=True, read_only=False)
    rows: list[dict] = []
    for ws in wb.worksheets:
        if ws.title not in ("Summary", "Historical"):
            continue
        measure, months, label_col = None, {}, None
        for r in ws.iter_rows():
            for c in r:
                if isinstance(c.value, str) and "(Historical" in c.value:
                    measure = ("sales" if "Retail Sales" in c.value
                               else "production" if "Production" in c.value else "exports")
                    label_col, months = c.column, {}
            if measure is None or label_col is None:
                continue
            cells = {c.column: c.value for c in r if c.column >= label_col}
            dates = {k: v.date() for k, v in cells.items() if isinstance(v, datetime)}
            if len(dates) > 6:
                months = dates
                continue
            label = cells.get(label_col)
            if not months or not isinstance(label, str):
                continue
            for col, month in months.items():
                if isinstance(cells.get(col), (int, float)):
                    rows.append(dict(measure=measure, region=norm(label), month=month,
                                     units=int(cells[col]), vintage=vintage, source=xlsx.name))
    return rows


def latest(df: pd.DataFrame, group: list[str], item: str) -> pd.DataFrame:
    """表（group）ごとに最新の資料を1つ選び、その資料の値だけを使う。

    地域ごとに最新を選ぶと、途中で廃止された区分（スペインの生産は後に「その他」へ統合）が
    古い資料から残り、二重計上になる。同じ発行年月なら改定反映済みの Excel を PDF より優先する。
    """
    df = df.assign(_rank=[(v, s.endswith(".xlsx")) for v, s in zip(df.vintage, df.source)])
    best = df.groupby(group)["_rank"].transform("max")
    out = df[df["_rank"] == best].drop(columns="_rank")
    return out.drop_duplicates([*group, item], keep="last").sort_values([*group, item], ignore_index=True)


def extract() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    pdfs = sorted(RAW_MONTHLY.glob("*.pdf"))
    xlsx = sorted(RAW_MONTHLY.glob("*.xlsx"))
    with ThreadPoolExecutor(max_workers=8) as ex:
        parsed = list(ex.map(parse_pdf, pdfs))
        hist = [r for rows in ex.map(parse_historical, xlsx) for r in rows]
    # 見出し行（月名や Region など）も「ラベル＋数字」に見えるため、既知の地域だけを残す
    raw = pd.DataFrame([r for rows, _ in parsed for r in rows] + hist)
    raw = raw[[r in REGIONS[m] for m, r in zip(raw.measure, raw.region)]]
    models = pd.DataFrame([m for _, ms in parsed for m in ms])
    models = models.assign(is_subtotal=models.model.str.contains(MODEL_SUBTOTALS))
    keys = ["measure", "region", "month"]
    monthly = latest(raw, ["measure", "month"], "region")
    first = (raw.sort_values([*keys, "vintage"]).groupby(keys, as_index=False).first()
             .rename(columns={"units": "first_units", "vintage": "first_vintage"}))
    revisions = monthly.merge(first[[*keys, "first_units", "first_vintage"]], on=keys)
    revisions = revisions[revisions.units != revisions.first_units].reset_index(drop=True)
    return monthly, latest(models, ["month"], "model"), revisions


if __name__ == "__main__":
    m, us, rev = extract()
    print(m.groupby(["measure", "region"]).month.agg(["count", "min", "max"]).to_string())
    print(us.groupby("model").month.agg(["count", "min", "max"]).to_string())
    print("改定", len(rev))
