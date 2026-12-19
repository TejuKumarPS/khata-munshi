import json
import os
import re
import time
import urllib.error
import urllib.request

import boto3
from botocore.config import Config

from shared.names import has_hindi, latin

MODEL_ID = os.environ.get("MODEL_ID") or os.environ.get("BEDROCK_MODEL_ID", "")
BEDROCK_REGION = os.environ.get("BEDROCK_REGION", "ap-south-1")
_client = boto3.client(
    "bedrock-runtime",
    region_name=BEDROCK_REGION,
    config=Config(retries={"max_attempts": 1}, connect_timeout=2, read_timeout=6),
)

INTERPRET_SYSTEM = """You turn what an Indian kirana shopkeeper says into ledger actions.
The sentence is English, Hindi in Devanagari letters, or Hinglish. It came from speech to text, so fix obvious mishearings using CUSTOMERS and common shop goods (doll -> dal, sures -> Suresh).

Return ONLY JSON: {"actions": [ACTION, ...]}. Use one ACTION for each separate thing that happened, usually one. Leave out empty fields.
ACTION: {"intent": "credit|payment|change_amount|cancel_last|query_balance|unclear", "customer_ids": [], "new_customer_name": "", "new_customer_description": "", "new_customer_phone": "", "amount": 0, "note": ""}

intent:
- credit: the customer took goods, or money is put on their account (took, bought, udhaar liya, likh do, baaki likho, le gaye, ko diya).
- payment: the customer paid money back (paid, gave, wapas diye, ne diye, chuka diye, jama kiye, paisa aaya). "X se 200 mile" or "mil gaye" means the shop received it from X.
- change_amount: the last entry had a wrong amount and the right one is said (pehle wala galat tha 300 tha, 200 nahi 300 likho). amount is the right one.
- cancel_last: remove the last entry (hata do, galti se likh diya, cancel kar do).
- query_balance: asks how much a customer owes (kitna baaki hai, how much does X owe, hisaab batao).
- unclear: anything else, or no usable name, or an amount is needed but missing.

customer_ids: ids from CUSTOMERS only. If only a name is said and several customers share it, return all of their ids. If a word fits one description (dairy wala, bhaiya, tailor), return only that one. If nobody matches, leave it empty and fill new_customer_name, new_customer_description if one is said ("Sai building"), and new_customer_phone only if a 10-digit number is said.
Repeat the customer in every ACTION about them.
Names, descriptions and notes are always in English letters (किरण -> Kiran, चावल -> chawal).
amount: whole rupees, never a phone number. Hindi numbers: dedh sau 150, dhai sau 250, saade teen sau 350, saath 60, saat 7, pachaas 50, pachhattar 75, hazaar 1000, dedh hazaar 1500, and all others.
note: the goods in one or two words, if any.
Never invent customers or ids. Never guess an amount.

Examples, with CUSTOMERS e1 Ramesh (dairy wala), e2 Ramesh (bhaiya, B-block), e3 Suresh (tailor):
"Suresh took 200 rupees of doll on credit" -> {"actions":[{"intent":"credit","customer_ids":["e3"],"amount":200,"note":"dal"}]}
"Ramesh ne sau rupaye udhaar liye" -> {"actions":[{"intent":"credit","customer_ids":["e1","e2"],"amount":100}]}
"सुरेश ने पचास रुपये वापस दिए" -> {"actions":[{"intent":"payment","customer_ids":["e3"],"amount":50}]}
"किरण ने 100 का सामान लिया और 50 दिए" -> {"actions":[{"intent":"credit","new_customer_name":"Kiran","amount":100,"note":"saamaan"},{"intent":"payment","new_customer_name":"Kiran","amount":50}]}
"naya customer Amit Sai building 250 udhaar" -> {"actions":[{"intent":"credit","new_customer_name":"Amit","new_customer_description":"Sai building","amount":250}]}
"Ramesh dairy wale ka pehle wala galat tha, 300 tha" -> {"actions":[{"intent":"change_amount","customer_ids":["e1"],"amount":300}]}
"Suresh ki last entry hata do" -> {"actions":[{"intent":"cancel_last","customer_ids":["e3"]}]}
"How much does Ramesh from B-block owe?" -> {"actions":[{"intent":"query_balance","customer_ids":["e2"]}]}
"aaj bahut garmi hai" -> {"actions":[{"intent":"unclear"}]}"""

CHOOSE_SYSTEM = """A shopkeeper was asked which customer they meant. They answered with a short phrase in Hinglish or English.
Return ONLY one JSON object: {"customer_id": "<id from the list or null>"}.
Match by description words (dairy wala, bhaiya, B-block) by what they owe, or by position (pehla or pehle wala or first = first, doosra or dusra or second = second, teesra or third = third). "The one" alone says nothing. Return null if the answer fits none of them, or more than one."""

REMINDER_SYSTEM = """You write a short payment reminder in simple English from a kirana shopkeeper to a customer.
Two short sentences. Polite and respectful. Start with the customer's name. Mention the exact amount in rupees using digits. No threats. No emojis.
If days is 14 or more, be slightly firmer but still respectful. Reply with the message only."""


# API Gateway gives up at 30 seconds and the app at 20, so the whole chain has to end before that.
BUDGET_S = 18
CALL_S = 6
# Yes or no and "which one" go to a small model, which has a free limit of its own.
FAST_MODEL = os.environ.get("FAST_MODEL", "openai/gpt-oss-20b")

# Which model answered last, for the timing log.
last_call = {}


class HttpError(RuntimeError):
    def __init__(self, code, body, wait):
        super().__init__(f"HTTP {code}: {body[:300]}")
        self.code, self.wait = code, wait
        self.body = body


def retry_after(e, default):
    """How long a "too many requests" answer asks to wait, in seconds."""
    try:
        return min(300.0, max(1.0, float(e.headers.get("retry-after"))))
    except (TypeError, ValueError, AttributeError):
        return default


def _post_json(url, payload, headers, timeout):
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"content-type": "application/json", "user-agent": "khata-munshi/1.0", **headers},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")[:8000]
        raise HttpError(e.code, body, retry_after(e, 20)) from e


def _call_gemini(model, key, url, system, user, max_tokens, as_json, timeout):
    endpoint = (
        url
        if ":generateContent" in url
        else f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    )
    config = {"temperature": 0, "maxOutputTokens": max_tokens}
    if as_json:
        config["responseMimeType"] = "application/json"
    data = _post_json(
        endpoint,
        {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": config,
        },
        # In a header, so the key never ends up in an error message or a log.
        {"x-goog-api-key": key},
        timeout,
    )
    parts = data["candidates"][0]["content"]["parts"]
    return "".join(p.get("text", "") for p in parts)


def _call_openai_compat(model, key, url, system, user, max_tokens, as_json, timeout):
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": 0,
        "max_tokens": max(max_tokens, 1000),
    }
    if "api.groq.com" in url:
        if as_json:
            body["response_format"] = {"type": "json_object"}
        if "gpt-oss" in model:
            body["reasoning_effort"] = "low"
    data = _post_json(url, body, {"authorization": f"Bearer {key}"}, timeout)
    msg = data["choices"][0]["message"]
    content = msg.get("content")
    if not content:
        raise RuntimeError(f"Empty content from {model} (likely reasoning tokens exhausted max_tokens)")
    return content


def _infer_provider(key, model, url):
    if url:
        if "generativelanguage.googleapis.com" in url:
            return "gemini", model or "gemini-3.8-flash", url
        return "openai", model, url
    if key.startswith("AIza") or model.startswith("gemini"):
        return "gemini", model or "gemini-3.8-flash", ""
    if key.startswith("gsk_") or "gpt-oss" in model or "groq" in model:
        return "openai", model or "openai/gpt-oss-120b", "https://api.groq.com/openai/v1/chat/completions"
    if key.startswith("sk-or-") or model.startswith("openrouter/") or model.endswith(":free"):
        return "openai", model or "openrouter/free", "https://openrouter.ai/api/v1/chat/completions"
    return None, model, ""


def _slot(slot):
    """(kind, model, url, key) of a fallback, or None if it is not set up."""
    key = os.environ.get(f"FALLBACK{slot}_KEY", "").strip()
    if not key:
        return None
    model = os.environ.get(f"FALLBACK{slot}_MODEL", "").strip()
    kind, model, url = _infer_provider(key, model, os.environ.get(f"FALLBACK{slot}_URL", "").strip())
    if kind is None or (kind == "openai" and not url):
        raise ValueError(f"Set FALLBACK{slot}_URL for custom model {model or 'unknown'}")
    return kind, model, url, key


def groq_key():
    """The first Groq key among the fallbacks, also used for speech to text."""
    keys = (os.environ.get(f"FALLBACK{n}_KEY", "").strip() for n in (1, 2, 3))
    return next((k for k in keys if k.startswith("gsk_")), "")


def chat_models():
    """
    The models that can use tools, best first: (name, model, url, key). All of them take the same OpenAI
    style request, Gemini too. The small Groq model comes last, because it gets some Hindi amounts wrong.
    """
    found = []
    for n in (1, 2, 3):
        try:
            slot = _slot(n)
        except ValueError as e:
            print("fallback skipped:", e)
            continue
        if not slot:
            continue
        kind, model, url, key = slot
        if kind == "gemini":
            url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
        found.append(("gemini" if kind == "gemini" else url.split("/")[2], model, url, key))
    if groq_key():
        found.append(("api.groq.com", FAST_MODEL, "https://api.groq.com/openai/v1/chat/completions", groq_key()))
    return found


def resting(model):
    return time.time() < _resting.get(model, 0)


def rest(model, error):
    """Leaves a model alone for as long as it asked, after "too many requests"."""
    if isinstance(error, HttpError) and error.code == 429:
        _resting[model] = time.time() + error.wait


_bedrock_retry_at = 0.0
# A model that said "too many requests" is left alone until it is ready again.
_resting = {}


def _converse(system, user, max_tokens=300, as_json=False, fast=False):
    global _bedrock_retry_at
    started = time.time()
    last_call.clear()

    def left():
        return BUDGET_S - (time.time() - started)

    def answered(provider, model, t):
        now = time.time()
        last_call.update(provider=provider, model=model, llm_ms=round((now - t) * 1000),
                         chain_ms=round((now - started) * 1000))

    model_id = MODEL_ID or os.environ.get("MODEL_ID") or os.environ.get("BEDROCK_MODEL_ID", "")
    last_err = None
    if model_id and time.time() >= _bedrock_retry_at:
        t = time.time()
        try:
            r = _client.converse(
                modelId=model_id,
                system=[{"text": system}],
                messages=[{"role": "user", "content": [{"text": user}]}],
                inferenceConfig={"maxTokens": max_tokens, "temperature": 0},
            )
            text = r["output"]["message"]["content"][0]["text"]
            answered("bedrock", model_id, t)
            return text
        except Exception as e:
            last_err = e
            if "Operation not allowed" in str(e):
                _bedrock_retry_at = time.time() + 60.0
            print("bedrock primary error, trying fallbacks:", repr(e))

    tries = []
    for n in (1, 2, 3):
        try:
            found = _slot(n)
        except ValueError as e:
            last_err = e
            continue
        if found and fast and "api.groq.com" in found[2]:
            tries.append((found[0], FAST_MODEL, *found[2:]))
        if found:
            tries.append(found)
    # Last of all, because it gets some Hindi amounts wrong. It has its own limit, so it is often still free.
    if not fast and groq_key():
        tries.append(("openai", FAST_MODEL, "https://api.groq.com/openai/v1/chat/completions", groq_key()))
    for kind, model, url, key in tries:
        if left() < 1.5:
            break
        if time.time() < _resting.get(model, 0):
            last_err = last_err or RuntimeError(f"{model} is rate limited")
            continue
        t = time.time()
        call = _call_gemini if kind == "gemini" else _call_openai_compat
        try:
            out = call(model, key, url, system, user, max_tokens, as_json, min(CALL_S, left()))
            answered("gemini" if kind == "gemini" else url.split("/")[2], model, t)
            return out
        except Exception as e:
            last_err = e
            if isinstance(e, HttpError) and e.code == 429:
                _resting[model] = time.time() + e.wait
            print(f"{model} error:", repr(e))

    raise last_err or RuntimeError("No Bedrock model or fallback key configured")


def _json(text):
    cleaned = re.sub(r"```(?:json)?|```", "", text).strip()
    m = re.search(r"\{.*\}", cleaned, re.S)
    if not m:
        return {}
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return {}


def _customer_lines(customers):
    return "\n".join(
        f'{c["customer_id"]} | {c["name"]} ({c.get("name_hi", "")}) | {c.get("description", "")} ({c.get("description_hi", "")})'
        for c in customers
    )


def _action(a, customers):
    """One action from the model, with everything it made up taken out."""
    known = {c["customer_id"] for c in customers}
    ids = a.get("customer_ids")
    a = {**a, "customer_ids": [i for i in (ids if isinstance(ids, list) else []) if i in known]}
    for field in ("new_customer_name", "new_customer_description", "note"):
        value = a.get(field)
        a[field] = value.strip() if isinstance(value, str) else ""
    a["new_customer_name"] = latin(a["new_customer_name"])
    for field in ("new_customer_description", "note"):
        if has_hindi(a[field]):
            a[field] = latin(a[field]).lower()
    return a


def interpret_entry(transcript, customers):
    """{"actions": [...]}. An older single answer, without the list, is read the same way."""
    user = f"CUSTOMERS:\n{_customer_lines(customers)}\n\nSENTENCE: {transcript}"
    try:
        out = _json(_converse(INTERPRET_SYSTEM, user, 400, as_json=True))
    except Exception as e:
        print("interpret error", repr(e))
        return {"actions": []}
    actions = out.get("actions") if isinstance(out.get("actions"), list) else [out]
    return {"actions": [_action(a, customers) for a in actions if isinstance(a, dict) and a]}


def choose_customer(transcript, candidates):
    lines = "\n".join(
        f'{c["id"]} | {c.get("name", "")} | {c.get("description", "")} | owes {c.get("balance", "?")}' for c in candidates
    )
    try:
        out = _json(
            _converse(CHOOSE_SYSTEM, f"CANDIDATES:\n{lines}\n\nANSWER: {transcript}", 100, as_json=True, fast=True)
        )
    except Exception as e:
        print("choose error", repr(e))
        return None
    cid = out.get("customer_id")
    return cid if cid in {c["id"] for c in candidates} else None


def reminder_template(name, amount):
    return "Hello {}, you have {} rupees pending. Please pay when convenient. Thank you!".format(
        name, amount
    )


def write_reminder(name, amount, days):
    fallback = reminder_template(name, amount)
    try:
        text = _converse(
            REMINDER_SYSTEM,
            f"Customer name: {name}. Amount due: {amount}. Days since last entry: {days}.",
            200,
        ).strip()
        if str(amount) in text and name in text and len(text) <= 300:
            return text
    except Exception as e:
        print("reminder error", repr(e))
    return fallback
