"""Main Lambda handler for khata-data (ledger, speech, reminders, summary, reset)."""

import base64
import os
import traceback
import uuid
from typing import Any, Dict, List, Optional

import boto3

from reminders import build_ledger, list_reminders, refresh_reminders
from shared import db, http
from shared.seed_data import seed_all

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-south-1"
_polly = None


def get_polly():
    """Return a cached boto3 Polly client."""
    global _polly
    if _polly is None:
        _polly = boto3.client("polly", region_name=REGION)
    return _polly


def _parse_amount(value: Any) -> Optional[int]:
    """Parse a positive whole rupee amount (< 1,000,000), or return None."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        amt = value
    elif isinstance(value, str) and value.strip().isdigit():
        amt = int(value.strip())
    else:
        return None
    if 0 < amt < 1_000_000:
        return amt
    return None


def build_summary(day: Optional[str] = None) -> Dict[str, Any]:
    """Build and store the daily summary for an Indian date YYYY-MM-DD."""
    target_day = day or db.ist_day()
    day_entries = db.entries_for_day(target_day)

    total_credit = 0
    total_paid = 0
    entries_count = 0

    for entry in day_entries:
        if entry.get("voided", False):
            continue
        entries_count += 1
        amt = int(entry.get("amount", 0))
        if entry.get("type") == "credit":
            total_credit += amt
        elif entry.get("type") == "payment":
            total_paid += amt

    rows, total_due = build_ledger()
    top_dues: List[Dict[str, Any]] = [
        {"name": r["name"], "balance": int(r["balance"])}
        for r in rows
        if r["balance"] > 0
    ][:3]

    if entries_count == 0:
        text_hi = f"आज {target_day} को अभी कोई एंट्री नहीं हुई है। कुल बकाया {total_due} रुपये है।"
    else:
        text_hi = (
            f"आज कुल {total_credit} रुपये उधार और {total_paid} रुपये जमा हुए, "
            f"कुल {entries_count} एंट्री। पूरा बकाया {total_due} रुपये है।"
        )
    if top_dues:
        top = top_dues[0]
        text_hi += f" सबसे ज़्यादा बकाया {top['name']} के {top['balance']} रुपये हैं।"

    summary = {
        "date": target_day,
        "total_credit": total_credit,
        "total_paid": total_paid,
        "entries_count": entries_count,
        "total_due": total_due,
        "top_dues": top_dues,
        "text_hi": text_hi,
        "generated_at": db.now_utc_iso(),
    }
    db.table(db.SUMMARIES_TABLE).put_item(Item=summary)
    return summary


def _handle_get_entries(query: Dict[str, str]) -> Dict[str, Any]:
    customer_id = (query.get("customer_id") or "").strip()
    if not customer_id:
        return http.err(400, "customer_id is required")
    if not db.get_customer(customer_id):
        return http.err(400, f"Unknown customer_id: {customer_id}")
    return http.ok({"entries": db.entries_for(customer_id)})


def _handle_create_customer(body: Dict[str, Any]) -> Dict[str, Any]:
    name = (body.get("name") or "").strip()
    if not name:
        return http.err(400, "name is required")

    customer_id = "c" + uuid.uuid4().hex[:6]
    item = {
        "customer_id": customer_id,
        "name": name,
        "name_hi": (body.get("name_hi") or "").strip(),
        "description": (body.get("description") or "").strip(),
        "description_hi": (body.get("description_hi") or "").strip(),
        "created_at": db.now_utc_iso(),
    }
    db.table(db.CUSTOMERS_TABLE).put_item(Item=item)
    return http.ok({"customer_id": customer_id, "name": name})


def _handle_post_entries(body: Dict[str, Any]) -> Dict[str, Any]:
    action = (body.get("action") or "").strip()
    customer_id = (body.get("customer_id") or "").strip()
    if not action or not customer_id:
        return http.err(400, "action and customer_id are required")

    customer = db.get_customer(customer_id)
    if not customer:
        return http.err(400, f"Unknown customer_id: {customer_id}")

    entries_tbl = db.table(db.ENTRIES_TABLE)

    if action in ("credit", "payment"):
        amount = _parse_amount(body.get("amount"))
        if amount is None:
            return http.err(400, "amount must be a whole number from 1 to 999999")

        request_id = (body.get("request_id") or "").strip()
        if request_id:
            for existing in db.entries_for(customer_id):
                if existing.get("request_id") == request_id and not existing.get("voided", False):
                    return http.ok(
                        {
                            "ok": True,
                            "entry_id": existing["entry_id"],
                            "balance": db.balance(customer_id),
                            "customer": customer,
                        }
                    )

        ts = db.now_utc_iso()
        entry_id = str(uuid.uuid4())
        item: Dict[str, Any] = {
            "customer_id": customer_id,
            "ts": ts,
            "entry_id": entry_id,
            "type": action,
            "amount": amount,
            "note": (body.get("note") or "").strip(),
            "transcript": (body.get("transcript") or "").strip(),
            "day": db.ist_day(ts),
            "voided": False,
            "voided_reason": "",
            "corrects_entry_id": "",
        }
        if request_id:
            item["request_id"] = request_id

        entries_tbl.put_item(Item=item)
        return http.ok(
            {
                "ok": True,
                "entry_id": entry_id,
                "balance": db.balance(customer_id),
                "customer": customer,
            }
        )

    if action == "change_amount":
        target_id = (body.get("entry_id") or "").strip()
        new_amount = _parse_amount(body.get("amount"))
        if not target_id or new_amount is None:
            return http.err(400, "entry_id and valid amount are required")

        latest = db.latest_entry(customer_id)
        if not latest or latest.get("entry_id") != target_id:
            return http.err(400, "Only the newest non-voided entry can be changed")

        entries_tbl.update_item(
            Key={"customer_id": customer_id, "ts": latest["ts"]},
            UpdateExpression="SET voided = :v, voided_reason = :r",
            ExpressionAttributeValues={":v": True, ":r": "changed"},
        )

        ts = db.now_utc_iso()
        new_entry_id = str(uuid.uuid4())
        entries_tbl.put_item(
            Item={
                "customer_id": customer_id,
                "ts": ts,
                "entry_id": new_entry_id,
                "type": latest["type"],
                "amount": new_amount,
                "note": (body.get("note") or latest.get("note") or "").strip(),
                "transcript": (body.get("transcript") or "").strip(),
                "day": db.ist_day(ts),
                "voided": False,
                "voided_reason": "",
                "corrects_entry_id": target_id,
            }
        )
        return http.ok(
            {
                "ok": True,
                "entry_id": new_entry_id,
                "balance": db.balance(customer_id),
                "customer": customer,
            }
        )

    if action == "cancel_last":
        latest = db.latest_entry(customer_id)
        if not latest:
            return http.err(400, "No active entry to cancel")

        entries_tbl.update_item(
            Key={"customer_id": customer_id, "ts": latest["ts"]},
            UpdateExpression="SET voided = :v, voided_reason = :r",
            ExpressionAttributeValues={":v": True, ":r": "cancelled"},
        )
        return http.ok(
            {
                "ok": True,
                "entry_id": latest["entry_id"],
                "balance": db.balance(customer_id),
                "customer": customer,
            }
        )

    return http.err(400, f"Unsupported action: {action}")


def _handle_speak(body: Dict[str, Any]) -> Dict[str, Any]:
    text = (body.get("text") or "").strip()
    lang = (body.get("lang") or "hi-IN").strip()
    if not text:
        return http.err(400, "text is required")
    if len(text) > 500:
        return http.err(400, "text must be 500 characters or fewer")

    resp = get_polly().synthesize_speech(
        Text=text,
        OutputFormat="mp3",
        VoiceId="Kajal",
        Engine="neural",
        LanguageCode=lang,
    )
    audio_bytes = resp["AudioStream"].read()
    audio_b64 = base64.b64encode(audio_bytes).decode("ascii")
    return http.ok({"audio_base64": audio_b64, "content_type": "audio/mpeg"})


def _handle_get_summary() -> Dict[str, Any]:
    today = db.ist_day()
    resp = db.table(db.SUMMARIES_TABLE).get_item(Key={"date": today})
    item = resp.get("Item")
    if item:
        return http.ok(item)
    return http.ok(build_summary(today))


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Route EventBridge scheduled tasks and API Gateway HTTP requests."""
    if isinstance(event, dict) and event.get("task") in ("reminders", "summary"):
        task = event["task"]
        if task == "reminders":
            items = refresh_reminders()
            return {"ok": True, "task": "reminders", "count": len(items)}
        summary = build_summary()
        return {"ok": True, "task": "summary", "date": summary["date"]}

    auth_err = http.require_demo_key(event)
    if auth_err is not None:
        return auth_err

    try:
        method, path = http.get_method_and_path(event)

        if method == "GET" and path == "/health":
            return http.ok({"service": "khata-data"})
        if method == "GET" and path == "/ledger":
            rows, total_due = build_ledger()
            return http.ok({"customers": rows, "total_due": total_due})
        if method == "GET" and path == "/entries":
            return _handle_get_entries(http.get_query(event))
        if method == "POST" and path == "/customers":
            return _handle_create_customer(http.parse_body(event))
        if method == "POST" and path == "/entries":
            return _handle_post_entries(http.parse_body(event))
        if method == "POST" and path == "/speak":
            return _handle_speak(http.parse_body(event))
        if method == "GET" and path == "/reminders":
            return http.ok({"reminders": list_reminders()})
        if method == "POST" and path == "/reminders/refresh":
            return http.ok({"reminders": refresh_reminders()})
        if method == "GET" and path == "/summary":
            return _handle_get_summary()
        if method == "POST" and path == "/summary/refresh":
            return http.ok(build_summary())
        if method == "POST" and path == "/demo/reset":
            seed_all()
            return http.ok({"ok": True})

        return http.err(404, f"Not found: {method} {path}")
    except ValueError as exc:
        return http.err(400, str(exc))
    except Exception as exc:
        print(f"Unhandled error in khata-data: {exc}\n{traceback.format_exc()}")
        return http.err(500, "Internal server error")
