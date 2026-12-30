from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_MONTHLY = ROOT / "data/raw/monthly"
RAW_IR = ROOT / "data/raw/ir"
TXT = ROOT / "data/interim/txt"
REFERENCE = ROOT / "data/reference"
CURATED = ROOT / "data/curated"
WEB_DATA = ROOT / "web/public/data"
