"""Ledger aggregation and overdue reminder helpers for khata-data."""

import urllib.parse
from datetime import datetime, timezone
from typing import Any, Dict, List, Tuple

from shared import db


def build_ledger() -> Tuple[List[Dict[str, Any]], int]:
    """Compute sorted customer ledger rows and total_due across all customers."""
    customers = db.list_customers()
    entries = db.all_entries()

    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for entry in entries:
        grouped.setdefault(entry["customer_id"], []).append(entry)

    now = datetime.now(timezone.utc)
    rows: List[Dict[str, Any]] = []
    total_due = 0

    for cust in customers:
        cid = cust["customer_id"]
        cust_entries = grouped.get(cid, [])
        active_entries = [e for e in cust_entries if not e.get("voided", False)]

        bal = db.compute_balance(cust_entries)
        last_ts = max((e["ts"] for e in active_entries), default=None)
        if last_ts:
            days_since = max(0, (now - db.parse_iso_utc(last_ts)).days)
        else:
            days_since = None

        overdue = bool(bal > 0 and days_since is not None and days_since >= 7)
        total_due += bal

        rows.append(
            {
                "customer_id": cid,
                "name": cust.get("name", ""),
                "name_hi": cust.get("name_hi", ""),
                "description": cust.get("description", ""),
                "description_hi": cust.get("description_hi", ""),
                "balance": bal,
                "last_entry_ts": last_ts,
                "days_since_last_entry": days_since,
                "overdue": overdue,
            }
        )

    rows.sort(key=lambda r: (-r["balance"], r["name"].lower()))
    return rows, total_due


def _generate_message(name: str, name_hi: str, amount: int, days: int) -> str:
    """Use Person A's shared.llm.write_reminder if present, else deterministic Hindi template."""
    try:
        from shared.llm import write_reminder  # type: ignore

        msg = write_reminder(name, amount, days)
        if isinstance(msg, str) and msg.strip():
            return msg.strip()
    except Exception:
        pass

    display_name = name_hi or name
    return (
        f"नमस्ते {display_name} जी, शर्मा जनरल स्टोर से बोल रहा हूँ। "
        f"आपका ₹{amount} बकाया {days} दिन से बाकी है। "
        f"कृपया सुविधा अनुसार भुगतान कर दें। धन्यवाद!"
    )


def list_reminders() -> List[Dict[str, Any]]:
    """Read stored reminders from khata_reminders, sorted by balance descending."""
    items = db._scan_all(db.table(db.REMINDERS_TABLE))
    items.sort(key=lambda r: -int(r.get("balance", 0)))
    return items


def refresh_reminders() -> List[Dict[str, Any]]:
    """Recompute overdue customers, update khata_reminders, and delete cleared ones."""
    rows, _ = build_ledger()
    overdue_rows = [r for r in rows if r["overdue"]]
    overdue_ids = {r["customer_id"] for r in overdue_rows}

    tbl = db.table(db.REMINDERS_TABLE)
    existing = db._scan_all(tbl, ProjectionExpression="customer_id")
    for item in existing:
        if item["customer_id"] not in overdue_ids:
            tbl.delete_item(Key={"customer_id": item["customer_id"]})

    now_iso = db.now_utc_iso()
    saved: List[Dict[str, Any]] = []
    for r in overdue_rows:
        bal = int(r["balance"])
        days = int(r["days_since_last_entry"])
        msg_hi = _generate_message(r["name"], r.get("name_hi", ""), bal, days)
        item = {
            "customer_id": r["customer_id"],
            "name": r["name"],
            "balance": bal,
            "days_since_last_entry": days,
            "message_hi": msg_hi,
            "whatsapp_url": f"https://wa.me/?text={urllib.parse.quote(msg_hi)}",
            "generated_at": now_iso,
        }
        tbl.put_item(Item=item)
        saved.append(item)

    saved.sort(key=lambda r: -int(r["balance"]))
    return saved
