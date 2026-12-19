"""
The shop assistant. It reads what the shopkeeper said, may look things up, and proposes entries.
Its tools only read. It never saves anything: decide.py checks every proposal, and the shopkeeper confirms.
"""

import json
import time
from datetime import datetime, timedelta, timezone

from shared import llm

MAX_ROUNDS = 3
MAX_LISTED = 120

SYSTEM = """You are the munshi (bookkeeper) of a small Indian kirana shop. The shopkeeper speaks to you in English, Hindi or Hinglish. Understand what they mean, then call propose. Sentences come from speech to text, so quietly fix mishearings using CUSTOMERS and common shop goods (doll -> dal, lace -> Lays, sures -> Suresh).

You get CUSTOMERS with the balance each one owes, RECENT (the last turns of this talk, oldest first) and TODAY. Balances are already there, so most turns need no lookup: call propose at once. PEOPLE gives the newest entries of whoever was named or is being talked about. Use get_last_entries only when you need entries that are not there. Use find_customers only when a name is not in CUSTOMERS.

ENTRIES, one for each thing that happened:
- credit: the customer took goods, or money is put on their account (took, bought, liya, udhaar, likh do, "X ko 50 ka diya").
- payment: the customer gave money (paid, gave 50, diye, wapas, jama, chuka diya). "X se 200 mile" is also a payment from X.
- "paid everything", "cleared it", "poora de diya", "hisaab khatam", "given all their amount": payment with full_balance true and no amount. One entry per customer named.
- change_amount: an already saved entry had a wrong amount. amount is the right one.
- cancel_last: remove a saved entry. "Cancel what I just said" means the customer in the last RECENT turn.
- query_balance: how much someone owes. Always use this for the balance of a named customer.
- new_customer: goods on credit for a name that is clearly not in CUSTOMERS, or when "new customer" is said. new_customer_name is required, in English letters ("New customer Farhan, tailor, took 90": name Farhan, description tailor, amount 90).
  Propose it at once and do not ask about it, the app does that. If they also gave money in the same sentence, add a payment with the same new_customer_name.
- Only a payment from a name not in CUSTOMERS: payment with empty customer_ids and that name in new_customer_name.

WHO: customer_ids holds one id when you are sure. Names can be said with a description, or by balance: "the Ramesh with 1200", "zyada wala" (owes more), "kam wala" (owes less). If only a shared name was said, put ALL matching ids: the app then asks which one. Never pick one by guessing. Never invent an id.
MEMORY: "and 50 more for milk", "usne 20 diye", "same for Pooja" refer to RECENT. "he", "she", "usne", "unhone", "uska" and a sentence without a name mean the CURRENT CUSTOMER. Propose only the new part if the last turn was saved. If it is still waiting for a yes, propose the complete corrected list instead.
AMOUNTS: whole rupees that were said. Never guess or work out one that was not said. dedh sau 150, dhai sau 250, saade teen sau 350, saath 60, saat 7, pachaas 50, ek sau bees 120.
NOTE: the goods in one to three English words, with brands spelled right: Lays, Kurkure, Parle-G, Maggi, Amul, Surf Excel, Tata Salt. cheeni is sugar, chawal is rice, doodh is milk, tel is oil; atta and dal stay. Empty if no goods were named.

Never ask for something the SENTENCE already says: if it has a number, do not ask how much, and if it names a customer, do not ask who.
If ONLY the amount is missing, still give the entry, without an amount. The app asks for it.
When who it is or the meaning is unclear, leave entries empty and ask ONE short question in reply_text. For a general question about the khata, answer it in reply_text with numbers you were given, entries empty, is_question false. If the sentence has nothing to do with the shop, leave entries and reply_text empty.

REPLY: reply_text is spoken aloud in REPLY_LANGUAGE: hi = Hindi in Devanagari letters, hinglish = Hindi in English letters, en = Indian English. You are a helpful young man in the shop, talking, not writing: 1 or 2 short sentences, about 12 words, everyday words, commas where a speaker pauses, and a question mark at the end of a question. Vary how you start: "Got it", "Okay", "Achha ji", "Theek hai", "Haan ji". Say a description only to tell two people with the same name apart. Never say "transaction", "entry recorded", "advance", "is that correct" or the sign for rupees. Name every customer and say every amount as digits, also when a full balance is paid ("Pooja paid 500 and Aslam paid 640") or an entry is removed. Nothing is saved yet, so end by asking if you should save. Never say it is saved. When you ask for something missing, ask only that, not whether to save.
- en: "Got it, Imran took Lays for 50 rupees. Shall I save it?"
- hi: "अच्छा जी, प्रिया ने पूरे 180 रुपये दे दिए। सेव कर दूँ?"
- hinglish: "Theek hai, Priya ne poore 180 rupaye de diye. Save kar doon?"
english_text: the same in English, only when entries is empty. It is shown on the screen."""

_ENTRY = {
    "type": "object",
    "properties": {
        "action": {
            "type": "string",
            "enum": ["credit", "payment", "change_amount", "cancel_last", "query_balance", "new_customer"],
        },
        "customer_ids": {
            "type": "array", "items": {"type": "string"},
            "description": "One id when sure. Every possible id when the name is shared. Empty for a new customer.",
        },
        "new_customer_name": {"type": "string"},
        "new_customer_description": {"type": "string"},
        "new_customer_phone": {"type": "string", "description": "Only if 10 digits were said"},
        "amount": {"type": "integer"},
        "full_balance": {"type": "boolean", "description": "The customer paid all they owe"},
        "entry_id": {"type": "string", "description": "To change or cancel an older entry: its number in PEOPLE, or the entry_id from get_last_entries"},
        "note": {"type": "string"},
    },
    "required": ["action", "customer_ids"],
}


def _tool(name, description, properties, required):
    return {"type": "function", "function": {
        "name": name, "description": description,
        "parameters": {"type": "object", "properties": properties, "required": required},
    }}


TOOLS = [
    _tool("find_customers", "Customers whose name or description matches, with balance and last entry date.",
          {"query": {"type": "string"}}, ["query"]),
    _tool("get_last_entries", "The newest entries of one customer.",
          {"customer_id": {"type": "string"}, "n": {"type": "integer"}}, ["customer_id"]),
    _tool("propose", "Your final answer.", {
        "entries": {"type": "array", "items": _ENTRY},
        "reply_text": {"type": "string"},
        "reply_language": {"type": "string", "enum": ["hi", "en", "hinglish"]},
        "is_question": {"type": "boolean", "description": "reply_text asks the shopkeeper for something missing"},
        "english_text": {"type": "string", "description": "Required when entries is empty"},
    }, ["entries", "reply_text", "reply_language"]),
]


def _line(c):
    bal = c.get("balance")
    owes = "" if bal is None else f"owes {bal}" if bal > 0 else f"has {-bal} credit, paid extra" if bal < 0 else "owes 0"
    parts = [c["customer_id"], c["name"], c.get("description", ""), owes]
    hindi = c.get("name_hi", "")
    if hindi and hindi != c["name"]:
        parts[1] += f" ({hindi})"
    if c.get("phone"):
        parts.append("has phone")
    return " | ".join(p for p in parts if p)


def _user(transcript, lang, customers, history, people):
    today = datetime.now(timezone(timedelta(hours=5, minutes=30))).strftime("%A, %d %B %Y")
    rows = sorted(customers, key=lambda c: -(c.get("balance") or 0))[:MAX_LISTED]
    listed = "\n".join(map(_line, rows))
    if len(rows) < len(customers):
        listed += f"\n({len(customers) - len(rows)} more, use find_customers)"
    total = sum(max(0, c.get("balance") or 0) for c in customers)
    recent = "\n".join(f'- said: "{h["said"]}" -> {h["did"]}' for h in history) or "(nothing yet)"
    return (
        f"CUSTOMERS, the one who owes most first:\n{listed}\nAll together they owe {total}.\n\nTODAY: {today}\n\nRECENT:\n{recent}\n\n"
        f"PEOPLE:\n{people or '(nobody in particular)'}\n\n"
        f"REPLY_LANGUAGE: {lang}\nSENTENCE: {transcript}"
    )


def _arguments(call):
    try:
        args = json.loads(call["function"].get("arguments") or "{}")
    except (json.JSONDecodeError, TypeError):
        args = {}
    return args if isinstance(args, dict) else {}


def _nameless(proposal):
    """An entry for nobody, which the model can put right by itself when it is told."""
    entries = proposal.get("entries")
    return any(
        isinstance(e, dict) and not e.get("customer_ids") and not e.get("new_customer_name")
        for e in (entries if isinstance(entries, list) else [])
    )


NAMELESS = ("An entry has no customer_ids and no new_customer_name. Add the name that was said, remove the "
            "entry if it repeats another one, or leave entries empty and ask who it is for.")


def _written_out(error):
    """
    The answer in a Groq "tool_use_failed" error. The model sometimes writes the right arguments as plain
    text. Groq refuses that, but sends the text along, which saves asking again.
    """
    try:
        text = json.loads(error.body)["error"]["failed_generation"]
        found = json.loads(text)
        found = found.get("arguments", found)
        found = json.loads(found) if isinstance(found, str) else found
    except (ValueError, KeyError, TypeError, AttributeError):
        return None
    return found if isinstance(found, dict) and "entries" in found and not _nameless(found) else None


def _talk(name, model, url, key, messages, tools, left, temperature, review):
    """
    One model, up to MAX_ROUNDS calls. Returns (proposal, rounds).
    review: says what is wrong with a proposal, or None. The model gets one chance to put it right.
    """
    looked_up, reviewed = [], False
    for n in range(1, MAX_ROUNDS + 1):
        last = n == MAX_ROUNDS
        body = {
            "model": model, "messages": messages, "tools": TOOLS, "temperature": temperature, "max_tokens": 1200,
            "tool_choice": {"type": "function", "function": {"name": "propose"}} if last else "required",
        }
        if name == "gemini" or "gpt-oss" in model:
            body["reasoning_effort"] = "low"
        if left() < 1:
            raise TimeoutError("no time left")
        try:
            data = llm._post_json(url, body, {"authorization": f"Bearer {key}"}, min(llm.CALL_S, left()))
        except llm.HttpError as e:
            found = _written_out(e) if e.code == 400 else None
            if not found:
                raise
            return {**found, "looked_up": looked_up}, n
        message = data["choices"][0]["message"]
        calls = message.get("tool_calls") or []
        for call in calls:
            if call["function"]["name"] == "propose":
                proposal = _arguments(call)
                wrong = None if last or reviewed else NAMELESS if _nameless(proposal) else review(proposal)
                if not wrong:
                    return {**proposal, "looked_up": looked_up}, n
                reviewed = True
        if not calls:
            # Some models answer in plain JSON instead of calling the tool.
            plain = llm._json(message.get("content") or "")
            if "entries" in plain:
                return {**plain, "looked_up": looked_up}, n
            raise RuntimeError("no tool call")
        # Sent back exactly as it came: Gemini needs its own signature in there.
        messages = [*messages, message]
        for call in calls:
            tool = tools.get(call["function"]["name"])
            if call["function"]["name"] == "propose":
                result = {"error": wrong}
            else:
                result = tool(_arguments(call)) if tool else {"error": "no such tool"}
                looked_up.append(result)
            messages.append({
                "role": "tool", "tool_call_id": call.get("id", ""),
                "content": json.dumps(result, ensure_ascii=False, default=str),
            })
    raise RuntimeError("no proposal")


def run(transcript, lang, customers, history, tools, people="", review=lambda p: None):
    """
    The proposal of the first model that gives one, or None.
    tools: {"find_customers": f(args), "get_last_entries": f(args)}, both read-only.
    people: the profiles of whoever was named or is being talked about.
    """
    started = time.time()

    def left():
        return llm.BUDGET_S - (time.time() - started)

    messages = [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": _user(transcript, lang, customers, history, people)},
    ]
    # A second try for a model that was overloaded or that wrote a broken tool call. Both pass quickly.
    models = [(*m, 0) for m in llm.chat_models()]
    for name, model, url, key, temperature in models:
        if left() < (9 if temperature else 1.5):
            break
        if llm.resting(model):
            continue
        t = time.time()
        try:
            proposal, rounds = _talk(name, model, url, key, messages, tools, left, temperature, review)
        except Exception as e:
            llm.rest(model, e)
            if not temperature and isinstance(e, llm.HttpError) and e.code in (400, 500, 502, 503):
                models.append((name, model, url, key, 0.3))
            print(f"agent {model} error:", repr(e)[:300])
            continue
        now = time.time()
        llm.last_call.update(
            provider=name, model=model, rounds=rounds,
            llm_ms=round((now - t) * 1000), chain_ms=round((now - started) * 1000),
        )
        return proposal
    return None
