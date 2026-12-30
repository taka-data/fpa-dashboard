"""日産IRサイトの月次実績（PDF・Excel）を取得する。取得済みのファイルは飛ばす。

原本は再配布せず data/raw/ に置く（.gitignore 済み）。決算資料（data/raw/ir/）は
https://www.nissan-global.com/JP/IR/FINANCIAL_RESULTS/ から手動で取得する。
"""

import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from pipeline.paths import RAW_MONTHLY

BASE = "https://www.nissan-global.com"
INDEX = f"{BASE}/JP/IR/PERFORMANCE/RESULT/"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; research-script)"}


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=60) as r:
        return r.read()


def save(path: str) -> str | None:
    out = RAW_MONTHLY / path.rsplit("/", 1)[-1]
    if out.exists() and out.stat().st_size > 0:
        return None
    out.write_bytes(fetch(BASE + path))
    time.sleep(0.5)
    return out.name


def main() -> None:
    RAW_MONTHLY.mkdir(parents=True, exist_ok=True)
    html = fetch(INDEX).decode("utf-8")
    paths = sorted(set(re.findall(r'"(/JP/IR/PERFORMANCE/ASSETS/[^"]+\.(?:pdf|xlsx))"', html)))
    with ThreadPoolExecutor(max_workers=4) as ex:
        new = [n for n in ex.map(save, paths) if n]
    print(f"掲載 {len(paths)} 件、新規取得 {len(new)} 件")


if __name__ == "__main__":
    main()
