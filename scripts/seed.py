"""CLI script to reset and seed the 'demo' shop in DynamoDB."""

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend"))

from shared import db  # noqa: E402
from shared.seed_data import reset  # noqa: E402


if __name__ == "__main__":
    db.set_shop(os.environ.get("SHOP_ID", "demo"))
    result = reset(True)
    print(f"Seeded shop '{db.sid()}': {result['customers']} customers and {result['entries']} entries.")
