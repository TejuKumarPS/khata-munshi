"""Per-shop overdue reminders using English text (stored in message_hi per contract)."""

import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List

from shared import db


def _generate_message(name: str, amount: int, days: int, shop_name: str) -> str:
    """Use Person A's shared.llm.write_reminder lazily if available, else English template."""
    try:
        from shared.llm import write_reminder  # type: ignore

        msg = write_reminder(name, amount, days)
        if isinstance(msg, str) and msg.strip():
            return msg.strip()
    except Exception:
        pass

    return (
        f"Hello {name}, this is a gentle reminder from {shop_name}. "
        f"Your pending balance is Rs {amount} (last entry {days} days ago). "
        f"Please settle it whenever convenient. Thank you!"
    )


def _build_one(row: Dict[str, Any], shop_name: str, now_iso: str) -> Dict[str, Any]:
    bal = int(row["balance"])
    days = int(row["days_since_last_entry"])
    msg = _generate_message(row["name"], bal, days, shop_name)
    return {
        "customer_id": row["customer_id"],
        "name": row["name"],
        "balance": bal,
        "days_since_last_entry": days,
        "message_hi": msg,
        "whatsapp_url": "https://wa.me/?text=" + urllib.parse.quote(msg),
        "generated_at": now_iso,
    }


def refresh_reminders() -> List[Dict[str, Any]]:
    """Recompute overdue customers for the active shop and persist khata_reminders."""
    overdue = [r for r in db.list_ledger() if r["overdue"]]
    shop = db.get_shop() or {}
    shop_name = (shop.get("shop_name") or "Sharma General Store").strip()
    now_iso = db.now_iso()

    if overdue:
        with ThreadPoolExecutor(max_workers=5) as pool:
            items = list(pool.map(lambda r: _build_one(r, shop_name, now_iso), overdue))
    else:
        items = []

    keep = {i["customer_id"] for i in items}
    for old in db.list_reminders():
        if old["customer_id"] not in keep:
            db.delete_reminder(old["customer_id"])
    for item in items:
        db.put_reminder(item)

    items.sort(key=lambda i: -int(i["balance"]))
    return items


def get_reminders() -> List[Dict[str, Any]]:
    """Return stored reminders for the active shop, building them if none exist yet."""
    items = db.list_reminders()
    if not items:
        return refresh_reminders()
    items.sort(key=lambda i: -int(i.get("balance", 0)))
    return items
