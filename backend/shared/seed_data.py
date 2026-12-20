"""The sample shop, and clearing one shop's data.

The customers and entries are in sample_shop.json. The app's sample mode has the same file
(frontend/src/sample-shop.json), and a test checks that the two stay equal.
"""

import json
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from shared import db

SAMPLE_SHOP: List[Dict[str, Any]] = json.loads(
    Path(__file__).with_name("sample_shop.json").read_text(encoding="utf-8"))

HISTORY_DAYS = 60


def _when(now: datetime, days_ago: int, nth: int) -> datetime:
    """A time of that day when the shop is open. Today's entries were made in the last hour or so.

    Never later in the day than it is now, because the app counts days in blocks of 24 hours.
    """
    if days_ago == 0:
        return now - timedelta(minutes=5 + nth)
    local = now.astimezone(db.IST)
    open_for = min(780, max(30, (local.hour - 8) * 60 + local.minute))
    day = (local - timedelta(days=days_ago)).replace(hour=8, minute=0, second=0, microsecond=0)
    return (day + timedelta(minutes=nth * 97 % open_for)).astimezone(timezone.utc)


def entries_of(customer: Dict[str, Any], now: datetime) -> List[Tuple[datetime, str, int, str]]:
    """One sample customer's entries with real times, oldest first.

    Someone who "clears on the 1st" pays, on each 1st, whatever the entries before it add up to.
    """
    number = int(customer["id"][1:])
    rows = [(_when(now, days_ago, number * 5 + i), kind, amount, note)
            for i, (days_ago, kind, amount, note) in enumerate(customer["entries"])]
    if customer.get("clears_on_first"):
        local = now.astimezone(db.IST)
        for days_ago in range(HISTORY_DAYS, -1, -1):
            paid_at = (local - timedelta(days=days_ago)).replace(hour=7, minute=45, second=0, microsecond=0)
            if paid_at.day != 1 or paid_at > local:
                continue
            due = sum(amount if kind == "credit" else -amount for at, kind, amount, _ in rows if at < paid_at)
            if due > 0:
                rows.append((paid_at.astimezone(timezone.utc), "payment", due, "1 tareekh ka hisaab, UPI"))
    return sorted(rows, key=lambda row: row[0])


def _iso(at: datetime) -> str:
    return at.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def reset(load_sample: bool = True, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Clear only the active shop's data and optionally load the sample customers."""
    db.clear_shop()
    if not db.get_shop():
        db.put_shop("Sharma General Store")
    if not load_sample:
        return {"customers": 0, "entries": 0}

    now = now or datetime.now(timezone.utc)
    created_at = _iso(now - timedelta(days=HISTORY_DAYS))
    total_entries = 0

    with db.customers_t.batch_writer() as c_batch:
        for c in SAMPLE_SHOP:
            item = {
                "customer_id": db.key(c["id"]),
                "shop_id": db.sid(),
                "name": c["name"],
                "name_hi": c["name_hi"],
                "description": c["description"],
                "description_hi": c["description_hi"],
                "created_at": created_at,
            }
            if c.get("phone"):
                item["phone"] = c["phone"]
            c_batch.put_item(Item=item)

    with db.entries_t.batch_writer() as e_batch:
        for c in SAMPLE_SHOP:
            for at, kind, amount, note in entries_of(c, now):
                ts = _iso(at)
                e_batch.put_item(
                    Item={
                        "customer_id": db.key(c["id"]),
                        "shop_id": db.sid(),
                        "ts": ts,
                        "entry_id": str(uuid.uuid4()),
                        "type": kind,
                        "amount": amount,
                        "note": note,
                        "transcript": f"{c['name']} {amount} {'udhaar' if kind == 'credit' else 'diye'}",
                        "day": db.ist_day(ts),
                        "voided": False,
                        "voided_reason": "",
                        "corrects_entry_id": "",
                    }
                )
                total_entries += 1

    return {"customers": len(SAMPLE_SHOP), "entries": total_entries}


def seed_all() -> Dict[str, Any]:
    """Alias for reset(True)."""
    return reset(True)
