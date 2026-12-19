"""
Rewrites customer names saved in Hindi letters: किरण -> Kiran. The Hindi spelling moves to name_hi.
Only prints what it would change. Add --apply to write it.

  python scripts/names_to_english.py [--shop demo] [--apply]
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "backend"))
from shared import db  # noqa: E402
from shared.names import has_hindi, latin  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--shop", default="demo")
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()

db.set_shop(args.shop)
found = [c for c in db.list_customers() if has_hindi(c["name"])]
for c in found:
    new = latin(c["name"])
    print(f'{c["customer_id"]}: {c["name"]} -> {new}')
    if args.apply:
        db.customers_t.update_item(
            Key={"customer_id": db.key(c["customer_id"])},
            UpdateExpression="SET #n = :n, name_hi = :h",
            ConditionExpression="#n = :h",
            ExpressionAttributeNames={"#n": "name"},
            ExpressionAttributeValues={":n": new, ":h": c["name"]},
        )
print(f"{len(found)} name(s) {'changed' if args.apply else 'to change. Nothing was written: add --apply'}")
