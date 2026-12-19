"""DynamoDB helpers for Khata Munshi with per-shop key isolation."""

import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional
from zoneinfo import ZoneInfo

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from shared.names import has_hindi, latin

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
    resp = customers_t.get_item(Key={"customer_id": key(customer_id)}, ConsistentRead=True)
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
    """Return the customer's newest non-voided entry, or None. Reads only as far back as it has to."""
    params = {
        "KeyConditionExpression": Key("customer_id").eq(key(customer_id)),
        "ScanIndexForward": False,
        "ConsistentRead": True,
        "Limit": 10,
    }
    while True:
        page = entries_t.query(**params)
        for entry in page.get("Items", []):
            if not entry.get("voided", False):
                return plain(entry)
        if "LastEvaluatedKey" not in page:
            return None
        params["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def _net(entries: List[Dict[str, Any]]) -> int:
    return sum(
        int(e["amount"]) if e.get("type") == "credit" else -int(e["amount"])
        for e in entries
        if not e.get("voided", False)
    )


def balance(customer_id: str) -> int:
    """Current net balance in whole rupees."""
    cust = get_customer(customer_id)
    return _balance_of(cust) if cust else 0


def _balance_of(cust: Dict[str, Any]) -> int:
    """The running total or, for a customer not saved to since totals exist, the sum of the entries."""
    return int(cust["balance"]) if "balance" in cust else _net(entries_for(cust["customer_id"]))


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
    name_hi = (body.get("name_hi") or name).strip()
    if has_hindi(name):
        name, name_hi = latin(name), name
    item: Dict[str, Any] = {
        "customer_id": key(cid),
        "shop_id": sid(),
        "name": name,
        "name_hi": name_hi,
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


def _entry_item(
    customer_id: str,
    etype: str,
    amount: Any,
    note: str = "",
    transcript: str = "",
    corrects: str = "",
    request_id: str = "",
    nth: int = 0,
) -> Dict[str, Any]:
    """A new credit or payment entry. `nth` keeps entries that are saved together a millisecond apart."""
    amt = parse_amount(amount)
    at = datetime.now(timezone.utc) + timedelta(milliseconds=nth)
    ts = at.isoformat(timespec="milliseconds").replace("+00:00", "Z")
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
        "corrects_entry_id": corrects,
    }
    if request_id:
        item["request_id"] = request_id
    return item


def _put(item: Dict[str, Any]) -> Dict[str, Any]:
    return {"Put": {
        "TableName": ENTRIES_TABLE, "Item": item, "ConditionExpression": "attribute_not_exists(entry_id)",
    }}


def _void(entry: Dict[str, Any], reason: str) -> Dict[str, Any]:
    """Only works on an entry that is still live, so two corrections cannot both win."""
    return {"Update": {
        "TableName": ENTRIES_TABLE,
        "Key": {"customer_id": key(entry["customer_id"]), "ts": entry["ts"]},
        "UpdateExpression": "SET voided = :v, voided_reason = :r",
        "ConditionExpression": "attribute_not_exists(voided) OR voided = :f",
        "ExpressionAttributeValues": {":v": True, ":r": reason, ":f": False},
    }}


def _set_balance(cust: Dict[str, Any], before: int, after: int) -> Dict[str, Any]:
    """
    Writes the running total, but only if nobody changed it since it was read. Customers from
    before running totals get theirs, added up from their entries, on their first save.
    """
    had = "balance" in cust
    return {"Update": {
        "TableName": CUSTOMERS_TABLE,
        "Key": {"customer_id": key(cust["customer_id"])},
        "UpdateExpression": "SET #b = :new",
        "ConditionExpression": "#b = :old" if had else "attribute_exists(customer_id) AND attribute_not_exists(#b)",
        "ExpressionAttributeNames": {"#b": "balance"},
        "ExpressionAttributeValues": {":new": after, **({":old": before} if had else {})},
    }}


SAVE_TRIES = 4


def _together(build: Callable[[], Any]) -> Any:
    """
    Runs build() -> (writes, result) and makes every write or none. If another save got in between,
    nothing was written, so it reads everything again and repeats.
    """
    for attempt in range(1, SAVE_TRIES + 1):
        writes, result = build()
        if not writes:
            return result
        try:
            _ddb.meta.client.transact_write_items(TransactItems=writes)
            return result
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code")
            if code != "TransactionCanceledException" or attempt == SAVE_TRIES:
                raise
            time.sleep(0.03 * attempt)


def _customer_or_error(cid: str) -> Dict[str, Any]:
    cust = get_customer(cid)
    if not cust:
        raise ValueError(f"Unknown customer_id: {cid}")
    return cust


def _saved(cust: Dict[str, Any], entry_id: str, bal: int) -> Dict[str, Any]:
    cid = cust["customer_id"]
    return {
        "ok": True,
        "entry_id": entry_id,
        "balance": bal,
        "customer": {"id": cid, "customer_id": cid, "name": cust["name"]},
    }


def _seen(cid: str, request_id: str) -> List[Dict[str, Any]]:
    """Entries this same request already wrote. A repeat comes soon after, so the newest are enough."""
    page = entries_t.query(
        KeyConditionExpression=Key("customer_id").eq(key(cid)),
        ScanIndexForward=False,
        ConsistentRead=True,
        Limit=25,
    )
    return [
        plain(e) for e in page.get("Items", [])
        if e.get("request_id") == request_id and not e.get("voided", False)
    ]


def _add_entries(lines: List[Dict[str, Any]], transcript: str, request_id: str) -> List[Dict[str, Any]]:
    """Saves one or more credits and payments, for one or more customers, all together."""
    for line in lines:
        if not (line.get("customer_id") or "").strip() or line.get("action") not in ("credit", "payment"):
            raise ValueError("every entry needs a customer_id and the action credit or payment")
        parse_amount(line.get("amount"))
    ids = list(dict.fromkeys(line["customer_id"].strip() for line in lines))

    def build():
        people = {cid: _customer_or_error(cid) for cid in ids}
        before = {cid: _balance_of(c) for cid, c in people.items()}
        if request_id:
            done = [e for cid in ids for e in _seen(cid, request_id)]
            if done:
                return [], [
                    _saved(people[e["customer_id"]], e["entry_id"], before[e["customer_id"]])
                    for e in sorted(done, key=lambda e: e["ts"])
                ]
        after, writes, results = dict(before), [], []
        for nth, line in enumerate(lines):
            cid = line["customer_id"].strip()
            item = _entry_item(
                cid, line["action"], line["amount"], line.get("note", ""), transcript, request_id=request_id, nth=nth,
            )
            after[cid] += item["amount"] if item["type"] == "credit" else -item["amount"]
            writes.append(_put(item))
            results.append((cid, item["entry_id"]))
        writes += [_set_balance(people[cid], before[cid], after[cid]) for cid in ids]
        return writes, [_saved(people[cid], entry_id, after[cid]) for cid, entry_id in results]

    return _together(build)


def _correct_last(cid: str, action: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """Changes or cancels one entry, the newest unless another is named. Nothing is deleted: the old one is marked as voided."""
    target_id = (body.get("entry_id") or "").strip()
    change = action == "change_amount"
    new_amount = parse_amount(body.get("amount")) if change else 0

    def build():
        cust = _customer_or_error(cid)
        if change and not target_id:
            raise ValueError("entry_id is required")
        old = latest_entry(cid)
        if old and target_id and old["entry_id"] != target_id:
            old = next((e for e in entries_for(cid) if e["entry_id"] == target_id and not e.get("voided")), None)
        # Also stops a repeated cancel from taking out the entry before it.
        if not old:
            raise ValueError("there is no such entry to change" if change else "no active entry to cancel")
        sign = 1 if old["type"] == "credit" else -1
        before = _balance_of(cust)
        after = before + sign * (new_amount - int(old["amount"]))
        writes = [_void(old, "changed" if change else "cancelled")]
        entry_id = old["entry_id"]
        if change:
            item = _entry_item(
                cid, old["type"], new_amount, body.get("note") or old.get("note", ""),
                body.get("transcript", ""), corrects=old["entry_id"],
            )
            entry_id = item["entry_id"]
            writes.append(_put(item))
        writes.append(_set_balance(cust, before, after))
        return writes, _saved(cust, entry_id, after)

    return _together(build)


def save_entry(body: Dict[str, Any]) -> Dict[str, Any]:
    """
    Apply credit, payment, change_amount, or cancel_last inside the active shop.
    {"entries": [...]} saves up to four credits and payments from one sentence: all of them or none.
    """
    request_id = (body.get("request_id") or "").strip()
    transcript = body.get("transcript", "")
    lines = body.get("entries")
    if lines is not None:
        if not isinstance(lines, list) or not 1 <= len(lines) <= 4 or not all(isinstance(x, dict) for x in lines):
            raise ValueError("entries must be a list of 1 to 4")
        results = _add_entries(lines, transcript, request_id)
        return {**results[0], "results": results}

    cid = (body.get("customer_id") or "").strip()
    action = (body.get("action") or "").strip()
    if not cid or not action:
        raise ValueError("action and customer_id are required")
    if action in ("credit", "payment"):
        return _add_entries([body], transcript, request_id)[0]
    if action in ("change_amount", "cancel_last"):
        return _correct_last(cid, action, body)
    raise ValueError(f"unknown action: {action}")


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
