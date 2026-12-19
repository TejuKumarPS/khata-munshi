"""
Checks what the agent proposes, in plain code, before anything reaches the card.
Balances and entries come from the database here, never from the model.
"""

import itertools
import math
import re

import decide as D
from shared import numbers
from shared.names import has_hindi, latin

MAX_AMOUNT = 999_999
LANGS = ("hi", "en", "hinglish")
ADVANCE = re.compile(r"\badvance\b|\badvans\b|एडवांस|अडवांस|ऐडवांस|पेशगी", re.I)

# Sentences the code says by itself: (English, Hindi, Hinglish). The card always shows the English one.
SAY = {
    "not_found": ("I can't find {name} in your khata.", "{name} आपके खाते में नहीं मिले।",
                  "{name} aapke khaate mein nahi mile."),
    "no_one": ("Who is this for?", "यह किसके लिए है?", "Yeh kiske liye hai?"),
    "how_much": ("How much was it?", "कितने रुपये थे?", "Kitne rupaye the?"),
    "one_at_a_time": ("Could you say those one at a time?", "ये एक-एक करके बताइए।", "Yeh ek ek karke bataiye."),
    "nothing_due": ("{name} owes nothing right now.", "{name} पर अभी कुछ बाकी नहीं है।",
                    "{name} par abhi kuch baaki nahi hai."),
    "no_entry": ("There is no entry of {name} to change.", "{name} की ऐसी कोई एंट्री नहीं है।",
                 "{name} ki aisi koi entry nahi hai."),
}


def _name(c, lang):
    hindi = c.get("name_hi") or ""
    return hindi if lang == "hi" and has_hindi(hindi) else c["name"]


def _say(key, lang, transcript, people=(), name="", listen=False):
    en, hi, hinglish = SAY[key]
    names = {x: " and ".join(_name(c, x) for c in people) or name for x in ("en", "hi")}
    names["hi"] = names["hi"].replace(" and ", " और ")
    spoken = {"en": en.format(name=names["en"]), "hi": hi.format(name=names["hi"]),
              "hinglish": hinglish.format(name=names["en"].replace(" and ", " aur "))}
    return {"status": "say", "text": spoken["en"], "reply": spoken[lang], "listen": listen,
            "lang": lang, "transcript": transcript}


def _could_be(amount, heard):
    """Said as it is, or worked out from what was said: "2 packets of 20", "50 and 30"."""
    if amount in heard:
        return True
    few = heard[:5]
    return any(
        amount in (sum(some), math.prod(some))
        for n in range(2, len(few) + 1) for some in itertools.combinations(few, n)
    )


# ---------------------------------------------------------------- the spoken reply

SAVED = re.compile(r"\b(saved|noted down|save kar di\w*|save ho ga\w*|likh di\w*|ho gaya|hata di\w*|removed)\b"
                   r"|सेव (कर दि|हो ग)|लिख दि|हो गया|हटा दि", re.I)
PAID = re.compile(r"\b(paid|pays|wapas|vapas|returned|chuka\w*|jama|cleared)\b|वापस|चुका|जमा", re.I)
TOOK = re.compile(r"\b(took|takes|taken|bought|udhaar|udhar|credit|liya|liye)\b|उधार|लिया|लिए|लिये", re.I)


def _sound(text):
    text = latin(text).lower()
    for a, b in (("ee", "i"), ("oo", "u"), ("aa", "a"), ("v", "w"), ("y", "i"), ("sh", "s")):
        text = text.replace(a, b)
    return re.sub(r"(.)\1", r"\1", text)


def _in_language(text, lang):
    return has_hindi(text) if lang == "hi" else not has_hindi(text)


def _numbers_ok(text, allowed, people=()):
    for c in people:
        for part in (c.get("description"), c.get("description_hi")):
            text = text.replace(part, " ") if part else text
    # "ek entry" is not an amount.
    return all(n == 1 or n in allowed for n in numbers.said(text))


def reply_fits(reply, lang, r, people):
    """
    True when the model's sentence says the same as the card. Otherwise the app uses its own sentence.
    people: the customers on the card.
    """
    reply = (reply or "").strip()
    if not reply or len(reply) > 240 or not _in_language(reply, lang) or SAVED.search(reply):
        return False
    if any(c["customer_id"] in reply for c in people) or re.search(r"[\[\](){}_|]", reply):
        return False  # nothing that only makes sense in writing
    spoken = _sound(reply)
    if any(_sound(c["name"]) not in spoken and (c.get("name_hi") or "\0") not in reply for c in people):
        return False
    lines = [r, *(r.get("more") or [])]
    if r["status"] == "needs_choice":
        if ASK_SAVE.search(reply):
            return False
        options = r["candidates"]
        allowed = {m["amount"] for m in lines if m.get("amount")} | {c["balance"] for c in people}
        allowed |= {c.get("amount") for c in options}
        return _numbers_ok(reply, allowed, people) and reply.endswith(("?", "।", ".")) and "?" in reply
    if r["status"] == "answer":
        heard = numbers.said(reply)
        return _numbers_ok(reply, {abs(r["balance"])}, people) and (not r["balance"] or abs(r["balance"]) in heard)
    if r["status"] != "ready" or "?" not in reply:
        return False
    target = (r.get("target_entry") or {}).get("amount")
    amounts = [m["amount"] for m in lines if m.get("amount")] or [target]
    heard = numbers.said(reply)
    if any(a not in heard for a in amounts):
        return False
    after = {abs(m["balance_after"]) for m in lines if m.get("balance_after") is not None}
    if not _numbers_ok(reply, {*amounts, *after, target, *(abs(c["balance"]) for c in people)}, people):
        return False
    kinds = {m["action"] for m in lines}
    if kinds == {"credit"}:
        return not PAID.search(reply)
    if kinds == {"payment"}:
        return not TOOK.search(reply)
    return True


# ---------------------------------------------------------------- the entries

# Nothing to save yet, so "How much was it? Save it?" must not ask that.
ASK_SAVE = re.compile(r"\s*((should i|shall i|can i) save( it)?|save it|(kya )?save kar (doon|du|dun)|"
                      r"(क्या )?सेव कर दूँ|(क्या )?सेव कर दूं)\s*\?\s*$", re.I)
NO_GOODS = {"items", "item", "goods", "things", "stuff", "saman", "samaan", "udhaar", "credit", "payment", "cash"}

def _entry(e):
    """One proposed entry as decide.py knows it, with everything of the wrong type taken out."""
    def text(field):
        value = e.get(field)
        return value.strip()[:80] if isinstance(value, str) else ""

    ids = e.get("customer_ids")
    if not isinstance(ids, list):
        ids = [e.get("customer_id") or ids]
    action = e.get("action")
    about, note = (latin(t).lower() if has_hindi(t) else t for t in (text("new_customer_description"), text("note")))
    return {
        "intent": "credit" if action == "new_customer" else action,
        "customer_ids": list(dict.fromkeys(i for i in ids if isinstance(i, str) and i)),
        "new_customer_name": latin(text("new_customer_name")),
        "new_customer_description": about,
        "new_customer_phone": text("new_customer_phone"),
        "amount": D._int(e.get("amount")) or None,
        "full": e.get("full_balance") is True and action == "payment",
        "entry_id": text("entry_id"),
        "note": "" if note.lower() in NO_GOODS else note,
    }


WAITING = re.compile(r"^WAITING FOR YES: (credit|payment) (\d+)(?: \(([^)]*)\))? for [^\[;]*\[([^\]]+)\]$")


def _correct_the_waiting_one(actions, history):
    """
    "No, make it 70" about an entry that still waits for a yes. There is nothing saved to change yet,
    and changing the one saved before it would be wrong, so this is the same entry with another amount.
    """
    waiting = WAITING.match(history[-1]["did"]) if history else None
    a = actions[0]
    if waiting and len(actions) == 1 and a["intent"] == "change_amount" and a["customer_ids"] == [waiting[4]]:
        a.update(intent=waiting[1], note=a["note"] or waiting[3] or "", entry_id="")


def _amount_heard(a, only_one, heard, earlier):
    """The amount, checked against the numbers that were really said. None when it was made up."""
    amount = a["amount"]
    if amount and _could_be(amount, heard):
        return amount
    # "do sau saath" is 260, whatever the model thinks.
    if only_one and len(heard) == 1 and 1 <= heard[0] <= MAX_AMOUNT:
        return heard[0]
    return amount if amount and amount in earlier else None


def check(p, customers, transcript, lang, history, get_balance, get_entries):
    """
    p: what the agent proposed. customers: this shop's, from the database.
    Returns the answer for the app, or None when there is nothing usable in the proposal.
    """
    by_id = {c["customer_id"]: c for c in customers}
    heard = numbers.said(transcript)
    earlier = {n for h in history for n in numbers.said(f'{h["said"]} {h["did"]}')}
    raw = p.get("entries")
    actions = [_entry(e) for e in raw if isinstance(e, dict)] if isinstance(raw, list) else []
    reply = p.get("reply_text") if isinstance(p.get("reply_text"), str) else ""
    asking = p.get("is_question") is True
    split = any(len(a["customer_ids"]) > 1 for a in actions)

    if not actions or (asking and not split and "?" in reply and not any(a["amount"] or a["full"] for a in actions)):
        english = p.get("english_text") if isinstance(p.get("english_text"), str) else ""
        known = {*heard, *earlier, *(abs(c.get("balance") or 0) for c in customers)}
        known.add(sum(max(0, c.get("balance") or 0) for c in customers))
        for found in p.get("looked_up") or []:
            known |= {v for row in (found if isinstance(found, list) else []) for v in row.values() if isinstance(v, int)}
        reply, english = ASK_SAVE.sub("", reply).strip(), ASK_SAVE.sub("", english).strip()
        # The screen is in English. Without an English version, the spoken line is better than nothing.
        english = english if english and lang != "en" else reply
        fine = [t for t in (reply.strip(), english) if t and len(t) <= 300 and _numbers_ok(t, known, customers)]
        if any(c["customer_id"] in t for c in customers for t in fine):
            return None
        if len(fine) < 2 or not _in_language(reply, lang) or SAVED.search(reply):
            return None
        return {"status": "say", "text": english, "reply": reply, "listen": asking or "?" in reply,
                "lang": lang, "transcript": transcript}

    if len(actions) > 4:
        return _say("one_at_a_time", lang, transcript)
    actions = [D._same_person(a, customers, transcript) for a in actions]
    _correct_the_waiting_one(actions, history)
    # "Kiran took 100 and gave 50", and Kiran is new: the payment belongs to the same new customer.
    joining = {a["new_customer_name"].lower() for a in actions if a["intent"] == "credit" and not a["customer_ids"]}
    for a in actions:
        if any(i not in by_id for i in a["customer_ids"]):
            a["customer_ids"] = [i for i in a["customer_ids"] if i in by_id]
            if not a["customer_ids"]:
                return _say("no_one", lang, transcript, listen=True)
        if len(a["customer_ids"]) > 1:
            # "Which Ramesh?" is only about people called Ramesh.
            names = [by_id[i]["name"].lower() for i in a["customer_ids"]]
            same = max(names, key=names.count)
            a["customer_ids"] = [i for i, n in zip(a["customer_ids"], names) if n == same or names.count(same) == 1]
        if a["intent"] not in ("credit", "payment", "change_amount", "cancel_last", "query_balance"):
            return None
        new = a["intent"] == "credit" or (a["intent"] == "payment" and a["new_customer_name"].lower() in joining)
        if not a["customer_ids"] and not (new and a["new_customer_name"]):
            if not a["new_customer_name"]:
                return _say("no_one", lang, transcript, listen=True)
            return _say("not_found", lang, transcript, name=a["new_customer_name"])

    if len(actions) > 1 and all(a["intent"] == "query_balance" and len(a["customer_ids"]) == 1 for a in actions):
        return _balances([by_id[a["customer_ids"][0]] for a in actions], lang, transcript, get_balance)

    running = {}
    for a in actions:
        if a["intent"] not in ("credit", "payment", "change_amount"):
            continue
        if a["full"]:
            # Each possible person has their own full amount, so this waits until it is known who it is.
            if len(a["customer_ids"]) == 1:
                cid = a["customer_ids"][0]
                a["amount"] = running.get(cid, get_balance(cid))
        else:
            a["amount"] = _amount_heard(a, len(actions) == 1, heard, earlier)
            if not a["amount"] or not 1 <= a["amount"] <= MAX_AMOUNT:
                return _say("how_much", lang, transcript, listen=True)
        if len(a["customer_ids"]) == 1 and a["amount"]:
            cid = a["customer_ids"][0]
            running[cid] = running.get(cid, get_balance(cid)) + (a["amount"] if a["intent"] == "credit" else -a["amount"])
    settled = [by_id[a["customer_ids"][0]] for a in actions
               if a["full"] and len(a["customer_ids"]) == 1 and (a["amount"] or 0) <= 0]
    if settled:
        return _say("nothing_due", lang, transcript, people=settled)

    def entry_of(cid):
        """The entry to change or cancel: the one that was looked up, the one with the amount said, or the newest."""
        entries = [e for e in get_entries(cid) if not e.get("voided")]
        wanted = actions[0]["entry_id"]
        match = next((e for e in entries if e["entry_id"] == wanted), None) if wanted else None
        if not match and actions[0]["intent"] == "cancel_last" and heard:
            match = next((e for e in entries if int(e["amount"]) in heard), None)
        return match or (entries[0] if entries else None)

    if len(actions) == 1 and actions[0]["full"] and len(actions[0]["customer_ids"]) > 1:
        r = _whose_full_balance(actions[0], by_id, customers, transcript, get_balance)
        if not r:
            return _say("nothing_due", lang, transcript, people=[by_id[actions[0]["customer_ids"][0]]])
    else:
        r = D.decide({"actions": actions}, customers, transcript, entry_of, get_balance)
    if r["status"] == "unclear":
        key = {D.T_ONE_AT_A_TIME: "one_at_a_time", D.T_NO_ENTRY: "no_entry"}.get(r["readback_text"])
        people = [by_id[i] for i in actions[0]["customer_ids"][:1]]
        return _say(key, lang, transcript, people=people) if key else None

    ids = {c["id"] for c in r.get("candidates", [])} or {
        m["customer"]["id"] for m in [r, *(r.get("more") or [])] if m.get("customer")
    }
    people = [{**by_id[i], "balance": get_balance(i)} for i in ids]
    r["lang"] = lang
    if _below_zero(r) and not ADVANCE.search(transcript):
        # Paid more than they owe. The app asks in so many words before it keeps an advance.
        r["advance"] = True
    elif r["status"] != "needs_new_customer" and reply_fits(reply, lang, r, people):
        r["reply"] = reply.strip()
    return r


def _below_zero(r):
    lines = [r, *(r.get("more") or [])] if r["status"] == "ready" else []
    return any(
        (m.get("balance_after") or 0) < 0 for m in lines if m.get("balance_after") is not None
    ) and any(m["action"] == "payment" for m in lines)


def _whose_full_balance(a, by_id, customers, transcript, get_balance):
    """ "Ramesh paid everything", with two of them. Each candidate brings their own amount."""
    owing = [by_id[i] for i in a["customer_ids"] if get_balance(i) > 0]
    if not owing:
        return None

    def one(c):
        bal = get_balance(c["customer_id"])
        return D.decide(
            {**a, "customer_ids": [c["customer_id"]], "amount": bal}, customers, transcript, lambda _: None, get_balance)

    if len(owing) == 1:
        return one(owing[0])
    ready = [(c, one(c)) for c in owing]
    return {
        "status": "needs_choice", "action": "payment", "amount": None, "note": a["note"],
        "question_text": D._which(owing[0]["name"], [c.get("description", "") for c in owing]),
        "candidates": [
            {**D._cust(c), "amount": r["amount"], "confirm_text": r["readback_text"],
             "target_entry": None, "balance_after": r["balance_after"]}
            for c, r in ready
        ],
        "transcript": transcript,
    }


def _balances(people, lang, transcript, get_balance):
    def line(c, x):
        n, bal = _name(c, x), get_balance(c["customer_id"])
        if bal <= 0:
            return SAY["nothing_due"][LANGS_AT[x]].format(name=n)
        return {"en": f"{n} owes {bal} rupees.", "hi": f"{n} पर {bal} रुपये बाकी हैं।",
                "hinglish": f"{n} par {bal} rupaye baaki hain."}[x]

    return {"status": "say", "text": " ".join(line(c, "en") for c in people),
            "reply": " ".join(line(c, lang) for c in people), "listen": False, "lang": lang, "transcript": transcript}


LANGS_AT = {"en": 0, "hi": 1, "hinglish": 2}
