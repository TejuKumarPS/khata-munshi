"""DynamoDB helpers for Khata Munshi with per-shop key isolation."""

import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-south-1"
try:
    IST = ZoneInfo("Asia/Kolkata")
except Exception:
    IST = timezone(timedelta(hours=5, minutes=30))

CUSTOMERS_TABLE = os.environ.get("CUSTOMERS_TABLE", "khata_customers")
ENTRIES_TABLE = os.environ.get("ENTRIES_TABLE", "khata_entries")
REMINDERS_TABLE = os.environ.get("REMINDERS_TABLE", "khata_reminders")
SUMMARIES_TABLE = os.environ.get("SUMMARIES_TABLE", "khata_summaries")
SHOPS_TABLE = os.environ.get("SHOPS_TABLE", "khata_shops")

_ddb = boto3.resource("dynamodb", region_name=REGION)
customers_t = _ddb.Table(CUSTOMERS_TABLE)
entries_t = _ddb.Table(ENTRIES_TABLE)
reminders_t = _ddb.Table(REMINDERS_TABLE)
summaries_t = _ddb.Table(SUMMARIES_TABLE)
shops_t = _ddb.Table(SHOPS_TABLE)

# Lambda processes one request per container concurrently, so module-level context is safe.
_shop: Dict[str, Optional[str]] = {"id": None}


def set_shop(shop_id: str) -> None:
    """Set the active shop_id for the current request or scheduled job iteration."""
    _shop["id"] = shop_id


def sid() -> str:
    """Return the active shop_id, raising if unset."""
    if not _shop["id"]:
        raise RuntimeError("shop not set")
    return _shop["id"]


def key(raw_id: str) -> str:
    """Prefix a logical customer_id or date with the active shop_id."""
    return f"{sid()}#{raw_id}"


def plain(item: Dict[str, Any], field: str = "customer_id") -> Dict[str, Any]:
    """Strip shop_id and the <shop_id># prefix from a DynamoDB item."""
    out = {k: v for k, v in item.items() if k != "shop_id"}
    val = out.get(field)
    if isinstance(val, str) and "#" in val:
        out[field] = val.split("#", 1)[1]
    return out


def now_iso() -> str:
    """Return current UTC timestamp in ISO 8601 format with milliseconds."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


now_utc_iso = now_iso


def parse_iso_utc(ts: str) -> datetime:
    """Parse an ISO 8601 timestamp string into a timezone-aware UTC datetime."""
    normalized = ts[:-1] + "+00:00" if ts.endswith("Z") else ts
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def ist_day(ts_iso: Optional[str] = None) -> str:
    """Convert an ISO timestamp (or now) to an Indian date string YYYY-MM-DD."""
    dt = parse_iso_utc(ts_iso) if ts_iso else datetime.now(timezone.utc)
    return dt.astimezone(IST).strftime("%Y-%m-%d")


def days_since(ts_iso: str) -> int:
    """Return non-negative whole days elapsed since an ISO UTC timestamp."""
    return max(0, (datetime.now(timezone.utc) - parse_iso_utc(ts_iso)).days)


def parse_amount(value: Any) -> int:
    """Validate and return a whole rupee amount from 1 to 999999 (accepts int or digit string)."""
    if isinstance(value, bool) or value is None:
        raise ValueError("amount must be a whole number from 1 to 999999")
    if isinstance(value, int):
        amt = value
    elif isinstance(value, str) and value.strip().isdigit():
        amt = int(value.strip())
    else:
        raise ValueError("amount must be a whole number from 1 to 999999")
    if not (0 < amt < 1_000_000):
        raise ValueError("amount must be a whole number from 1 to 999999")
    return amt


def scan_all(tbl, mine: bool = True, **kwargs) -> List[Dict[str, Any]]:
    """Scan a DynamoDB table completely, optionally filtered to the active shop_id."""
    params = dict(kwargs)
    if mine:
        shop_filter = Attr("shop_id").eq(sid())
        params["FilterExpression"] = (
            params["FilterExpression"] & shop_filter
            if "FilterExpression" in params
            else shop_filter
        )
    items: List[Dict[str, Any]] = []
    resp = tbl.scan(**params)
    items.extend(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = tbl.scan(ExclusiveStartKey=resp["LastEvaluatedKey"], **params)
        items.extend(resp.get("Items", []))
    return items


def _query_all(tbl, **kwargs) -> List[Dict[str, Any]]:
    """Query a DynamoDB table or GSI completely across paginated responses."""
    items: List[Dict[str, Any]] = []
    resp = tbl.query(**kwargs)
    items.extend(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = tbl.query(ExclusiveStartKey=resp["LastEvaluatedKey"], **kwargs)
        items.extend(resp.get("Items", []))
    return items


def list_customers() -> List[Dict[str, Any]]:
    """Return all customers for the active shop."""
    return [plain(i) for i in scan_all(customers_t, mine=True)]


def get_customer(customer_id: str) -> Optional[Dict[str, Any]]:
    """Return a single customer for the active shop, or None."""
    resp = customers_t.get_item(Key={"customer_id": key(customer_id)})
    item = resp.get("Item")
    return plain(item) if item else None


def entries_for(customer_id: str) -> List[Dict[str, Any]]:
    """Return all entries for a customer in the active shop, newest first."""
    items = _query_all(
        entries_t,
        KeyConditionExpression=Key("customer_id").eq(key(customer_id)),
        ScanIndexForward=False,
    )
    return [plain(i) for i in items]


def entries_by_day(day: str) -> List[Dict[str, Any]]:
    """Return all entries for an Indian date YYYY-MM-DD belonging to the active shop."""
    items = _query_all(
        entries_t,
        IndexName="by_day",
        KeyConditionExpression=Key("day").eq(day),
        FilterExpression=Attr("shop_id").eq(sid()),
        ScanIndexForward=False,
    )
    return [plain(i) for i in items]


def all_entries() -> List[Dict[str, Any]]:
    """Return all entries belonging to the active shop."""
    return [plain(i) for i in scan_all(entries_t, mine=True)]


def latest_entry(customer_id: str) -> Optional[Dict[str, Any]]:
    """Return the customer's newest non-voided entry, or None."""
    for entry in entries_for(customer_id):
        if not entry.get("voided", False):
            return entry
    return None


def _net(entries: List[Dict[str, Any]]) -> int:
    return sum(
        int(e["amount"]) if e.get("type") == "credit" else -int(e["amount"])
        for e in entries
        if not e.get("voided", False)
    )


def balance(customer_id: str) -> int:
    """Compute current net balance in whole rupees for a customer."""
    return _net(entries_for(customer_id))


def ledger_rows_from_data(
    customers: List[Dict[str, Any]], entries: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """Build sorted ledger rows from preloaded customers and entries."""
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for entry in entries:
        grouped.setdefault(entry["customer_id"], []).append(entry)

    rows: List[Dict[str, Any]] = []
    for cust in customers:
        cid = cust["customer_id"]
        cust_entries = grouped.get(cid, [])
        live = [e for e in cust_entries if not e.get("voided", False)]
        bal = _net(live)
        last_ts = max((e["ts"] for e in live), default=None)
        days = days_since(last_ts) if last_ts else None
        overdue = bool(last_ts and bal > 0 and days is not None and days >= 7)
        rows.append(
            {
                **cust,
                "phone": cust.get("phone") or None,
                "balance": bal,
                "last_entry_ts": last_ts,
                "days_since_last_entry": days,
                "overdue": overdue,
            }
        )
    rows.sort(key=lambda r: (-int(r["balance"]), r.get("name", "").lower()))
    return rows


def ledger_row(cust: Dict[str, Any]) -> Dict[str, Any]:
    """Compute a single ledger row for a customer dict."""
    return ledger_rows_from_data([cust], entries_for(cust["customer_id"]))[0]


def list_ledger() -> List[Dict[str, Any]]:
    """Load the active shop's full sorted ledger in two scans (no N+1 queries)."""
    return ledger_rows_from_data(list_customers(), all_entries())


def normalize_phone(value: Any) -> str:
    """Normalize an optional Indian mobile number to +91XXXXXXXXXX, or '' if empty."""
    if value is None or str(value).strip() == "":
        return ""
    digits = re.sub(r"\D", "", str(value))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise ValueError("phone must be a valid 10-digit Indian mobile number")
    return f"+91{digits}"


def _find_by_phone(phone: str, exclude_customer_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Return an existing customer in the active shop with the same normalized phone, or None."""
    if not phone:
        return None
    for existing in list_customers():
        if exclude_customer_id and existing["customer_id"] == exclude_customer_id:
            continue
        raw_existing = existing.get("phone")
        if not raw_existing:
            continue
        try:
            existing_phone = normalize_phone(raw_existing)
        except ValueError:
            continue
        if existing_phone == phone:
            return existing
    return None


def add_customer(body: Dict[str, Any]) -> Dict[str, Any]:
    """Create a new customer inside the active shop; return existing customer on duplicate phone."""
    name = (body.get("name") or "").strip()
    if not name:
        raise ValueError("name is required")
    phone = normalize_phone(body.get("phone"))
    existing = _find_by_phone(phone)
    if existing:
        return {
            "customer_id": existing["customer_id"],
            "name": existing.get("name", ""),
            "existing": True,
        }
    cid = "c" + uuid.uuid4().hex[:6]
    item: Dict[str, Any] = {
        "customer_id": key(cid),
        "shop_id": sid(),
        "name": name,
        "name_hi": (body.get("name_hi") or name).strip(),
        "description": (body.get("description") or "").strip(),
        "description_hi": (body.get("description_hi") or "").strip(),
        "created_at": now_iso(),
    }
    if phone:
        item["phone"] = phone
    customers_t.put_item(Item=item)
    out: Dict[str, Any] = {"customer_id": cid, "name": name}
    if phone:
        out["phone"] = phone
    return out


def set_customer_phone(body: Dict[str, Any]) -> Dict[str, str]:
    """Set or clear a customer's phone number inside the active shop, rejecting duplicates."""
    cid = (body.get("customer_id") or "").strip()
    if not cid:
        raise ValueError("customer_id is required")
    cust = get_customer(cid)
    if not cust:
        raise ValueError(f"Unknown customer_id: {cid}")

    phone = normalize_phone(body.get("phone"))
    if phone:
        other = _find_by_phone(phone, exclude_customer_id=cid)
        if other:
            raise ValueError(
                f"Phone number {phone} already belongs to {other.get('name', 'another customer')}"
            )
        customers_t.update_item(
            Key={"customer_id": key(cid)},
            UpdateExpression="SET phone = :p",
            ExpressionAttributeValues={":p": phone},
        )
    else:
        customers_t.update_item(
            Key={"customer_id": key(cid)},
            UpdateExpression="REMOVE phone",
        )
    return {"customer_id": cid, "phone": phone}


def add_entry(
    customer_id: str,
    etype: str,
    amount: Any,
    note: str = "",
    transcript: str = "",
    corrects: Optional[str] = None,
    request_id: str = "",
) -> Dict[str, Any]:
    """Insert a new credit or payment entry for a customer in the active shop."""
    amt = parse_amount(amount)
    ts = now_iso()
    item: Dict[str, Any] = {
        "customer_id": key(customer_id),
        "shop_id": sid(),
        "ts": ts,
        "entry_id": str(uuid.uuid4()),
        "type": etype,
        "amount": amt,
        "note": (note or "").strip(),
        "transcript": (transcript or "").strip(),
        "day": ist_day(ts),
        "voided": False,
        "voided_reason": "",
        "corrects_entry_id": corrects or "",
    }
    if request_id:
        item["request_id"] = request_id
    entries_t.put_item(Item=item)
    return plain(item)


def void_entry(customer_id: str, ts: str, reason: str) -> None:
    """Conditionally mark a non-voided entry as voided so concurrent corrections cannot both win."""
    try:
        entries_t.update_item(
            Key={"customer_id": key(customer_id), "ts": ts},
            UpdateExpression="SET voided = :v, voided_reason = :r",
            ConditionExpression="attribute_not_exists(voided) OR voided = :f",
            ExpressionAttributeValues={":v": True, ":r": reason, ":f": False},
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            raise ValueError("entry was already changed or cancelled; please refresh") from exc
        raise


def save_entry(body: Dict[str, Any]) -> Dict[str, Any]:
    """Apply credit, payment, change_amount, or cancel_last inside the active shop."""
    cid = (body.get("customer_id") or "").strip()
    action = (body.get("action") or "").strip()
    if not cid or not action:
        raise ValueError("action and customer_id are required")

    cust = get_customer(cid)
    if not cust:
        raise ValueError(f"Unknown customer_id: {cid}")

    if action in ("credit", "payment"):
        request_id = (body.get("request_id") or "").strip()
        if request_id:
            for existing in entries_for(cid):
                if existing.get("request_id") == request_id and not existing.get("voided", False):
                    return {
                        "ok": True,
                        "entry_id": existing["entry_id"],
                        "balance": balance(cid),
                        "customer": {"id": cid, "customer_id": cid, "name": cust["name"]},
                    }
        item = add_entry(
            cid,
            action,
            body.get("amount"),
            body.get("note", ""),
            body.get("transcript", ""),
            request_id=request_id,
        )
    elif action == "change_amount":
        target_id = (body.get("entry_id") or "").strip()
        old = latest_entry(cid)
        if not old or old.get("entry_id") != target_id:
            raise ValueError("only the newest non-voided entry can be changed")
        new_amt = parse_amount(body.get("amount"))
        void_entry(cid, old["ts"], "changed")
        item = add_entry(
            cid,
            old["type"],
            new_amt,
            body.get("note") or old.get("note", ""),
            body.get("transcript", ""),
            corrects=old["entry_id"],
        )
    elif action == "cancel_last":
        old = latest_entry(cid)
        if not old:
            raise ValueError("no active entry to cancel")
        void_entry(cid, old["ts"], "cancelled")
        item = old
    else:
        raise ValueError(f"unknown action: {action}")

    return {
        "ok": True,
        "entry_id": item["entry_id"],
        "balance": balance(cid),
        "customer": {"id": cid, "customer_id": cid, "name": cust["name"]},
    }


# ---- reminders and summaries ----
def list_reminders() -> List[Dict[str, Any]]:
    """Return all stored reminders for the active shop."""
    return [plain(i) for i in scan_all(reminders_t, mine=True)]


def put_reminder(item: Dict[str, Any]) -> None:
    """Save a reminder scoped to the active shop."""
    reminders_t.put_item(Item={**item, "customer_id": key(item["customer_id"]), "shop_id": sid()})


def delete_reminder(customer_id: str) -> None:
    """Delete a reminder scoped to the active shop."""
    reminders_t.delete_item(Key={"customer_id": key(customer_id)})


def get_summary(day: str) -> Optional[Dict[str, Any]]:
    """Return the stored summary for the active shop on day YYYY-MM-DD, or None."""
    item = summaries_t.get_item(Key={"date": key(day)}).get("Item")
    return plain(item, "date") if item else None


def put_summary(item: Dict[str, Any]) -> None:
    """Save a daily summary scoped to the active shop."""
    summaries_t.put_item(Item={**item, "date": key(item["date"]), "shop_id": sid()})


# ---- shops ----
def get_shop() -> Optional[Dict[str, Any]]:
    """Return the active shop metadata row from khata_shops, or None."""
    return shops_t.get_item(Key={"shop_id": sid()}).get("Item")


def put_shop(name: str) -> Dict[str, Any]:
    """Create or update the active shop row in khata_shops."""
    item = {"shop_id": sid(), "shop_name": name, "created_at": now_iso()}
    shops_t.put_item(Item=item)
    return item


def all_shop_ids() -> List[str]:
    """Return all shop_ids in khata_shops."""
    return [i["shop_id"] for i in scan_all(shops_t, mine=False)]


def clear_shop() -> None:
    """Delete only the active shop's customers, entries, reminders, and summaries."""
    shop_entries = scan_all(entries_t, mine=True)
    if shop_entries:
        with entries_t.batch_writer() as batch:
            for e in shop_entries:
                batch.delete_item(Key={"customer_id": e["customer_id"], "ts": e["ts"]})

    shop_customers = scan_all(customers_t, mine=True)
    if shop_customers:
        with customers_t.batch_writer() as batch:
            for c in shop_customers:
                batch.delete_item(Key={"customer_id": c["customer_id"]})

    shop_reminders = scan_all(reminders_t, mine=True)
    if shop_reminders:
        with reminders_t.batch_writer() as batch:
            for r in shop_reminders:
                batch.delete_item(Key={"customer_id": r["customer_id"]})

    shop_summaries = scan_all(summaries_t, mine=True)
    if shop_summaries:
        with summaries_t.batch_writer() as batch:
            for s in shop_summaries:
                batch.delete_item(Key={"date": s["date"]})
