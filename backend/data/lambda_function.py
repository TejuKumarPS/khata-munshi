"""Main Lambda handler for khata-data (multi-shop ledger, auth setup, Polly, reminders, summary)."""

import base64
import json
import os
import re
import time
import traceback
from typing import Any, Dict, List
from xml.sax.saxutils import escape

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

import reminders
import summary
from shared import db, http, seed_data

REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-south-1"
# Kajal's most natural voice ("generative") is not offered in Mumbai, so it is asked for in Frankfurt.
# Set this to nothing to use only the neural voice.
GENERATIVE_REGION = os.environ.get("POLLY_GENERATIVE_REGION", "eu-central-1")
# Only in English: her generative Hindi sounds wrong, and AWS lists her generative voice for en-IN.
GENERATIVE_LANGS = ("en-IN",)
GENERATIVE_REST_S = 300

_polly = {}
_generative_off = {}
_generative_why = {}


def get_polly(region: str = REGION):
    """Return a cached boto3 Polly client. Short waits: the shopkeeper is listening."""
    if region not in _polly:
        _polly[region] = boto3.client(
            "polly", region_name=region,
            config=Config(connect_timeout=2, read_timeout=4, retries={"max_attempts": 1}),
        )
    return _polly[region]


def to_ssml(text: str, name: str = "") -> str:
    """A slightly slower pace, and a short pause after the customer's name where there is one."""
    # XML refuses control characters, even escaped.
    said, who = (escape(re.sub(r"[\x00-\x1f]", " ", part or "").strip()) for part in (text, name))
    if who:
        # "Ramesh's" stays in one piece, and so does a name inside a longer word.
        said = re.sub(
            rf"(?<!\w){re.escape(who)}(?![\w'\u2019])", lambda m: m[0] + '<break time="150ms"/>', said, count=1
        )
    return f'<speak><prosody rate="95%">{said}</prosody></speak>'


def _voice(region: str, engine: str, said: str, lang: str) -> Dict[str, str]:
    resp = get_polly(region).synthesize_speech(
        Text=said, TextType="ssml" if said.startswith("<speak>") else "text", OutputFormat="mp3", VoiceId="Kajal", Engine=engine, LanguageCode=lang,
    )
    audio_b64 = base64.b64encode(resp["AudioStream"].read()).decode("ascii")
    return {"audio_base64": audio_b64, "content_type": "audio/mpeg", "engine": engine, "region": region}


def _log_voice(engine: str, region: str, lang: str, started: float, why: str = "") -> None:
    """Which voice was used, and why it was not the natural one. No words that were said."""
    line = {"at": "speak", "engine": engine, "region": region, "lang": lang, "ms": round((time.time() - started) * 1000)}
    print(json.dumps({**line, **({"why": why} if why else {})}))


def speak(text: str, lang: str = "en-IN", name: str = "") -> Dict[str, str]:
    """Kajal's generative voice for English. Her neural one for Hindi, or when the other is not available."""
    cleaned = (text or "").strip()
    if not cleaned or len(cleaned) > 500:
        raise ValueError("text must be 1 to 500 characters")
    lang = (lang or "en-IN").strip()
    if lang not in ("en-IN", "hi-IN"):
        raise ValueError("lang must be en-IN or hi-IN")
    started = time.time()
    wanted = GENERATIVE_REGION and lang in GENERATIVE_LANGS
    why = "switched off" if lang in GENERATIVE_LANGS else "neural for Hindi"
    if wanted and time.time() >= _generative_off.get(lang, 0):
        try:
            # Plain text: this voice finds its own pace and pauses, and sounds flatter when told how.
            audio = _voice(GENERATIVE_REGION, "generative", cleaned, lang)
            _log_voice("generative", GENERATIVE_REGION, lang, started)
            return audio
        except (BotoCoreError, ClientError) as e:
            # Leave it alone for a while, so that every reply does not wait for it first.
            _generative_off[lang] = time.time() + GENERATIVE_REST_S
            why = _generative_why[lang] = repr(e)[:200]
    elif wanted:
        why = f"resting after: {_generative_why.get(lang, '')}"
    audio = _voice(REGION, "neural", to_ssml(cleaned, name), lang)
    _log_voice("neural", REGION, lang, started, why)
    return audio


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
            started = time.time()
            saved = db.save_entry(body)
            # One JSON line per save. No names or amounts.
            print(json.dumps({
                "at": "save", "total_ms": round((time.time() - started) * 1000),
                "action": body.get("action") or "several", "entries": len(body.get("entries") or [0]),
            }))
            return http.resp(saved)
        if method == "POST" and path == "/speak":
            return http.resp(speak(body.get("text", ""), body.get("lang", "en-IN"), body.get("name", "")))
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
