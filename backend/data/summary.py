"""Per-shop daily summary builder with deterministic English text (stored in text_hi)."""

from typing import Any, Dict, List

from shared import db


def today() -> str:
    """Return today's Indian date YYYY-MM-DD."""
    return db.ist_day(db.now_iso())


def build_summary(day: str) -> Dict[str, Any]:
    """Compute summary stats for day YYYY-MM-DD inside the active shop."""
    day_entries = [e for e in db.entries_by_day(day) if not e.get("voided", False)]
    credit = sum(int(e["amount"]) for e in day_entries if e.get("type") == "credit")
    paid = sum(int(e["amount"]) for e in day_entries if e.get("type") == "payment")

    rows = db.list_ledger()
    due = sum(int(r["balance"]) for r in rows)
    top: List[Dict[str, Any]] = [
        {"name": r["name"], "balance": int(r["balance"])}
        for r in sorted((r for r in rows if r["balance"] > 0), key=lambda r: -int(r["balance"]))[:3]
    ]

    if not day_entries:
        text = f"No entries yet today ({day}). Total due is {due} rupees."
    else:
        text = (
            f"Today you gave {credit} rupees on credit and received {paid} rupees "
            f"across {len(day_entries)} entries. The total due is {due} rupees."
        )
    if top:
        top_str = ", ".join(f"{r['name']} {r['balance']} rupees" for r in top)
        text += f" Highest dues: {top_str}."

    return {
        "date": day,
        "total_credit": credit,
        "total_paid": paid,
        "entries_count": len(day_entries),
        "total_due": due,
        "top_dues": top,
        "text_hi": text,
        "generated_at": db.now_iso(),
    }


def refresh_summary() -> Dict[str, Any]:
    """Rebuild and store today's summary for the active shop."""
    item = build_summary(today())
    db.put_summary(item)
    return item


def get_summary() -> Dict[str, Any]:
    """Return today's summary for the active shop, building it if missing."""
    return db.get_summary(today()) or refresh_summary()
