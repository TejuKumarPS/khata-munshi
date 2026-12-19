"""Main Lambda handler for khata-data (multi-shop ledger, auth setup, Polly, reminders, summary)."""

import base64
import os
import traceback
from typing import Any, Dict, List

import boto3

import reminders
import summary
from shared import db, http, seed_data

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-south-1"
_polly = None


def get_polly():
    """Return a cached boto3 Polly client."""
    global _polly
    if _polly is None:
        _polly = boto3.client("polly", region_name=REGION)
    return _polly


def speak(text: str, lang: str = "hi-IN") -> Dict[str, str]:
    """Synthesize speech with Amazon Polly Kajal neural voice."""
    cleaned = (text or "").strip()
    if not cleaned or len(cleaned) > 500:
        raise ValueError("text must be 1 to 500 characters")
    voice_lang = (lang or "hi-IN").strip()
    resp = get_polly().synthesize_speech(
        Text=cleaned,
        OutputFormat="mp3",
        VoiceId="Kajal",
        Engine="neural",
        LanguageCode=voice_lang,
    )
    audio_b64 = base64.b64encode(resp["AudioStream"].read()).decode("ascii")
    return {"audio_base64": audio_b64, "content_type": "audio/mpeg"}


def _run_scheduled_task(task: str) -> Dict[str, Any]:
    """Run reminders or summary across every shop in khata_shops."""
    shop_ids = db.all_shop_ids()
    errors: List[Dict[str, str]] = []
    for shop_id in shop_ids:
        try:
            db.set_shop(shop_id)
            if task == "reminders":
                reminders.refresh_reminders()
            else:
                summary.refresh_summary()
        except Exception as exc:
            print(f"Scheduled task '{task}' failed for shop '{shop_id}': {exc}")
            errors.append({"shop_id": shop_id, "error": str(exc)})
    return {"ok": len(errors) == 0, "task": task, "shops": len(shop_ids), "errors": errors}


def lambda_handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Route EventBridge scheduled events and API Gateway HTTP API requests."""
    if isinstance(event, dict) and event.get("task") in ("reminders", "summary"):
        return _run_scheduled_task(event["task"])

    if http.is_options(event):
        return http.resp({}, 200)

    if not http.authorized(event):
        return http.err("unauthorized", 401)

    try:
        method, path, query, body = http.parse(event)

        if method == "GET" and path == "/health":
            return http.resp({"service": "khata-data"})
        if method == "GET" and path == "/me":
            who = http.identity(event)
            return http.resp({"user": who["user"], "shop": db.get_shop()})
        if method == "POST" and path == "/shop":
            name = (body.get("shop_name") or "").strip()
            if not name:
                raise ValueError("shop_name is required")
            shop = db.put_shop(name)
            if body.get("load_sample"):
                seed_data.reset(True)
            who = http.identity(event)
            return http.resp({"user": who["user"], "shop": shop})
        if method == "GET" and path == "/ledger":
            rows = db.list_ledger()
            return http.resp({"customers": rows, "total_due": sum(int(r["balance"]) for r in rows)})
        if method == "GET" and path == "/entries":
            cid = (query.get("customer_id") or "").strip()
            if not cid:
                raise ValueError("customer_id is required")
            if not db.get_customer(cid):
                raise ValueError(f"Unknown customer_id: {cid}")
            return http.resp({"entries": db.entries_for(cid)})
        if method == "POST" and path == "/customers":
            return http.resp(db.add_customer(body))
        if method == "POST" and path == "/customers/phone":
            return http.resp(db.set_customer_phone(body))
        if method == "POST" and path == "/entries":
            return http.resp(db.save_entry(body))
        if method == "POST" and path == "/speak":
            return http.resp(speak(body.get("text", ""), body.get("lang", "hi-IN")))
        if method == "GET" and path == "/reminders":
            return http.resp({"reminders": reminders.get_reminders()})
        if method == "POST" and path == "/reminders/refresh":
            return http.resp({"reminders": reminders.refresh_reminders()})
        if method == "GET" and path == "/summary":
            return http.resp(summary.get_summary())
        if method == "POST" and path == "/summary/refresh":
            return http.resp(summary.refresh_summary())
        if method == "POST" and path == "/demo/reset":
            seed_data.reset(bool(body.get("load_sample", True)))
            return http.resp({"ok": True})

        return http.err(f"not found: {method} {path}", 404)
    except ValueError as exc:
        return http.err(str(exc), 400)
    except Exception as exc:
        print(f"Unhandled error in khata-data: {exc}\n{traceback.format_exc()}")
        return http.err("server error", 500)
