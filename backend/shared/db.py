"""DynamoDB helpers shared across Khata Munshi Lambdas and scripts."""

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import boto3
from boto3.dynamodb.conditions import Key

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-south-1"
try:
    IST = ZoneInfo("Asia/Kolkata")
except Exception:
    IST = timezone(timedelta(hours=5, minutes=30))

CUSTOMERS_TABLE = os.environ.get("CUSTOMERS_TABLE", "khata_customers")
ENTRIES_TABLE = os.environ.get("ENTRIES_TABLE", "khata_entries")
REMINDERS_TABLE = os.environ.get("REMINDERS_TABLE", "khata_reminders")
SUMMARIES_TABLE = os.environ.get("SUMMARIES_TABLE", "khata_summaries")

_ddb = None


def get_ddb():
    """Return a cached boto3 DynamoDB resource."""
    global _ddb
    if _ddb is None:
        _ddb = boto3.resource("dynamodb", region_name=REGION)
    return _ddb


def table(name: str):
    """Return a DynamoDB Table resource by name."""
    return get_ddb().Table(name)


def now_utc_iso() -> str:
    """Return current UTC timestamp in ISO 8601 format with milliseconds."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso_utc(ts: str) -> datetime:
    """Parse an ISO 8601 timestamp string into a timezone-aware UTC datetime."""
    if ts.endswith("Z"):
        ts = ts[:-1] + "+00:00"
    dt = datetime.fromisoformat(ts)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def ist_day(ts: Optional[str] = None) -> str:
    """Convert an ISO timestamp (or now) to an Indian date string YYYY-MM-DD."""
    dt = parse_iso_utc(ts) if ts else datetime.now(timezone.utc)
    return dt.astimezone(IST).strftime("%Y-%m-%d")


def _scan_all(tbl, **kwargs) -> List[Dict[str, Any]]:
    """Scan a DynamoDB table completely across paginated responses."""
    items: List[Dict[str, Any]] = []
    resp = tbl.scan(**kwargs)
    items.extend(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = tbl.scan(ExclusiveStartKey=resp["LastEvaluatedKey"], **kwargs)
        items.extend(resp.get("Items", []))
    return items


def _query_all(tbl, **kwargs) -> List[Dict[str, Any]]:
    """Query a DynamoDB table or index completely across paginated responses."""
    items: List[Dict[str, Any]] = []
    resp = tbl.query(**kwargs)
    items.extend(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = tbl.query(ExclusiveStartKey=resp["LastEvaluatedKey"], **kwargs)
        items.extend(resp.get("Items", []))
    return items


def list_customers() -> List[Dict[str, Any]]:
    """Return all customers from khata_customers."""
    return _scan_all(table(CUSTOMERS_TABLE))


def get_customer(customer_id: str) -> Optional[Dict[str, Any]]:
    """Return a single customer by customer_id, or None."""
    resp = table(CUSTOMERS_TABLE).get_item(Key={"customer_id": customer_id})
    return resp.get("Item")


def entries_for(customer_id: str) -> List[Dict[str, Any]]:
    """Return all entries for a customer, newest first."""
    return _query_all(
        table(ENTRIES_TABLE),
        KeyConditionExpression=Key("customer_id").eq(customer_id),
        ScanIndexForward=False,
    )


def latest_entry(customer_id: str) -> Optional[Dict[str, Any]]:
    """Return the customer's newest non-voided entry, or None."""
    for entry in entries_for(customer_id):
        if not entry.get("voided", False):
            return entry
    return None


def compute_balance(entries: List[Dict[str, Any]]) -> int:
    """Compute net balance in whole rupees from a list of entry dicts."""
    total = 0
    for entry in entries:
        if entry.get("voided", False):
            continue
        amt = int(entry.get("amount", 0))
        if entry.get("type") == "credit":
            total += amt
        elif entry.get("type") == "payment":
            total -= amt
    return total


def balance(customer_id: str) -> int:
    """Return the customer's current balance in whole rupees."""
    return compute_balance(entries_for(customer_id))


def entries_for_day(day: str) -> List[Dict[str, Any]]:
    """Query all entries for an Indian date YYYY-MM-DD via the by_day GSI."""
    return _query_all(
        table(ENTRIES_TABLE),
        IndexName="by_day",
        KeyConditionExpression=Key("day").eq(day),
        ScanIndexForward=False,
    )


def all_entries() -> List[Dict[str, Any]]:
    """Scan all entries across all customers."""
    return _scan_all(table(ENTRIES_TABLE))
