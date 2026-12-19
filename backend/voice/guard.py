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
    "took": ("How much did {name} take?", "{name} ने कितने का लिया?", "{name} ne kitne ka liya?"),
    "gave": ("How much did {name} give?", "{name} ने कितने दिए?", "{name} ne kitne diye?"),
    "change": ("What should {name}'s entry be?", "{name} की एंट्री कितने की करनी है?", "{name} ki entry kitne ki karni hai?"),
    "took_or_gave": ("Did {name} take {n}, or give {n}?", "{name} ने {n} लिए या दिए?", "{name} ne {n} liye ya diye?"),
    "one_at_a_time": ("Could you say those one at a time?", "ये एक-एक करके बताइए।", "Yeh ek ek karke bataiye."),
    "nothing_due": ("{name} owes nothing right now.", "{name} पर अभी कुछ बाकी नहीं है।",
                    "{name} par abhi kuch baaki nahi hai."),
    "no_entry": ("There is no entry of {name} to change.", "{name} की ऐसी कोई एंट्री नहीं है।",
                 "{name} ki aisi koi entry nahi hai."),
    "never_saved": ("That one wasn't saved, so there's nothing to remove.", "वह सेव ही नहीं हुआ था, तो हटाने को कुछ नहीं है।",
                    "Woh save hi nahi hua tha, toh hataane ko kuch nahi hai."),
}


def _name(c, lang):
    hindi = c.get("name_hi") or ""
    return hindi if lang == "hi" and has_hindi(hindi) else c["name"]


def _say(key, lang, transcript, people=(), name="", listen=False, n=""):
    en, hi, hinglish = SAY[key]
    names = {x: " and ".join(_name(c, x) for c in people) or name for x in ("en", "hi")}
    names["hi"] = names["hi"].replace(" and ", " और ")
    spoken = {"en": en.format(name=names["en"], n=n), "hi": hi.format(name=names["hi"], n=n),
              "hinglish": hinglish.format(name=names["en"].replace(" and ", " aur "), n=n)}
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
# Nothing is ever removed or changed before the shopkeeper says yes, so a reply may not say that it was.
DONE = re.compile(r"\b(cancell?ed|removed|deleted|changed|updated|corrected|hata (diya|di|diye)|badal (diya|di|diye)|"
                  r"cancel kar (diya|di|diye))\b|हटा (दिया|दी|दिए)|बदल (दिया|दी|दिए)|कैंसल कर (दिया|दी|दिए)", re.I)
NOT_LIKE_A_PERSON = re.compile(r"\btransaction|\bis (that|this) correct|entry recorded|\badvance\b|₹|एडवांस|लेन-देन", re.I)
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
    if NOT_LIKE_A_PERSON.search(reply):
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
ASK_SAVE = re.compile(r"\s*((should i|shall i|can i) save( it)?|save it|(kya )?save kar ?(doon|du|dun|oon|un)|"
                      r"(क्या )?सेव कर(ू| दू)[ँं])\s*\?\s*$", re.I)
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


# ---------------------------------------------------------------- a second look, in plain code

_TOOK = numbers._set("took taken takes take bought buys purchased liya liye li lia udhaar udhar लिया लिए लिये ली उधार")
_PAID = numbers._set("paid pays repaid returned wapas vapas waapas jama chuka chukaya cleared mil mile mila वापस जमा चुका चुकाया मिले मिला मिल")
_GAVE = numbers._set("gave given gives give diye diya dia diyaa de दिए दिये दिया दी")
# "Maine Ramesh ko 200 diye" and "I gave Ramesh 200" are goods or money that went out.
_TO_THEM = numbers._set("ko maine mene i we humne को मैंने हमने")
_FROM = numbers._set("se from से")


def direction(transcript):
    """"credit" or "payment" when the verbs leave no doubt, or None."""
    w = set(numbers.words(transcript))
    if w & numbers._set("wrong galat change cancel hata hatao nahi not likh likho likhdo write daal daldo लिख डाल गलत नहीं हटा naam नाम"):
        return None
    took = bool(w & _TOOK) and not w & _FROM
    paid = bool(w & _PAID) or bool(w & _GAVE and not w & _TO_THEM)
    if took == paid or (paid and w & _TO_THEM):
        return None
    return "credit" if took else "payment"


def named(transcript, customers):
    """The customers whose name was said, exactly as it is written in the khata."""
    w = set(numbers.words(transcript))
    found = []
    for c in customers:
        names = [numbers.words(c.get(k) or "")[:1] for k in ("name", "name_hi")]
        if any(n and n[0] in w for n in names):
            found.append(c)
    return found


_CANCEL = numbers._set("cancel cancelled hata hatao hatado hataao delete remove undo mita mitao कैंसल कैंसिल हटा हटाओ हटाइए मिटा मिटाओ")
_JUST = numbers._set("just said abhi bola boli bole kaha अभी बोला बोली कहा")
_SAVED_ONE = re.compile(r"^SAVED: (?:credit|payment) \d+(?: \([^)]*\))? for [^\[;]*\[([^\]]+)\]$")


def undo(transcript, customers, history, lang):
    """
    "Cancel what I just said" is about the turn before, and that turn is known exactly, so no AI is needed.
    Returns a proposal, an answer with a status, or None when it is about something else.
    """
    w = set(numbers.words(transcript))
    if not history or not w & _CANCEL or len(w) > 10 or numbers.said(transcript):
        return None
    people = {c["customer_id"] for c in named(transcript, customers)}
    if people and not w & _JUST:
        return None
    did = history[-1]["did"]
    if did.startswith(("NOT SAVED", "WAITING")):
        return _say("never_saved", lang, transcript)
    saved = _SAVED_ONE.match(did)
    if not saved or (people and saved[1] not in people):
        return None
    return {"entries": [{"action": "cancel_last", "customer_ids": [saved[1]]}]}


_HOW_MUCH = re.compile(r"how much|what amount|the amount|kitn|कितन", re.I)
_WHO = re.compile(r"\bwho\b|which customer|\bkaun|\bkis(ne|ka|ke)\b|किस|कौन", re.I)


def problem(p, customers, transcript, history):
    """What is wrong with a proposal, in words the model can act on. None when nothing is."""
    raw = p.get("entries")
    entries = [_entry(e) for e in raw if isinstance(e, dict)] if isinstance(raw, list) else []
    reply = str(p.get("reply_text") or "")
    heard, people, way = numbers.said(transcript), named(transcript, customers), direction(transcript)
    if not entries:
        if DONE.search(reply) or DONE.search(str(p.get("english_text") or "")):
            return ("Nothing has been changed or removed. Propose it: cancel_last to remove an entry, change_amount to correct "
                    "one. If the last turn was NOT SAVED there is nothing to remove, so then say that it was never saved.")
        if "?" in reply and heard and _HOW_MUCH.search(reply):
            return f"The sentence already says the amount: {heard}. Propose the entry instead of asking."
        if "?" in reply and len(people) == 1 and _WHO.search(reply):
            return f"The sentence already names the customer: {people[0]['name']} [{people[0]['customer_id']}]. Do not ask who."
        return None
    if not entries[0]["customer_ids"] and not people:
        return None
    earlier = {n for h in history for n in numbers.said(f'{h["said"]} {h["did"]}')}
    ids = {c["customer_id"] for c in people}
    for e in entries:
        if e["intent"] not in ("credit", "payment", "change_amount"):
            continue
        if e["amount"] and not e["full"] and not _could_be(e["amount"], heard) and e["amount"] not in earlier and not len(heard) == 1:
            return f"{e['amount']} was not said. The numbers in the sentence are {heard}. Use those, or leave amount out."
        if not e["amount"] and not e["full"] and len(heard) > 1:
            return f"An entry has no amount, but the sentence has numbers: {heard}. Use them."
    if ids and all(e["customer_ids"] and not ids & set(e["customer_ids"]) for e in entries):
        return f"The sentence names {', '.join(sorted({c['name'] for c in people}))} {sorted(ids)}, but the entry is for someone else."
    if _against(entries, way):
        return f"The verb in the sentence means {way}, but the entry says {entries[0]['intent']}. Check who gave and who took."
    return None


def _against(entries, way):
    return bool(way) and len(entries) == 1 and entries[0]["intent"] in ("credit", "payment") and entries[0]["intent"] != way


def _needs_amount(a, people, lang, transcript):
    """Everything but the amount is known. The app asks for it, and reads the answer by itself."""
    key = "took" if a["intent"] == "credit" else "gave"
    said = _say(key, lang, transcript, people=people[:1], name=a["new_customer_name"])
    return {
        "status": "needs_amount", "action": a["intent"], "note": a["note"],
        "customer": D._cust(people[0]) if people else None,
        "new_customer_name": None if people else a["new_customer_name"],
        "new_customer_description": None if people else a["new_customer_description"] or None,
        "text": said["text"], "reply": said["reply"], "lang": lang, "transcript": transcript,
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
    way, people_said = direction(transcript), named(transcript, customers)
    if not actions and "?" in reply and _HOW_MUCH.search(reply) and way and people_said:
        # It asked for the amount, but said nothing about whose or what kind. The sentence does.
        actions = [_entry({"action": way, "customer_ids": [c["customer_id"] for c in people_said]})]
    known_but_for_the_amount = len(actions) == 1 and actions[0]["intent"] in ("credit", "payment") and (
        actions[0]["customer_ids"] or actions[0]["new_customer_name"])

    if not actions or (asking and not known_but_for_the_amount and "?" in reply
                       and not any(a["amount"] or a["full"] for a in actions)):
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
        if len(fine) < 2 or not _in_language(reply, lang) or SAVED.search(reply) or DONE.search(f"{reply} {english}"):
            return None
        return {"status": "say", "text": english, "reply": reply, "listen": asking or "?" in reply,
                "lang": lang, "transcript": transcript}

    if len(actions) > 4:
        return _say("one_at_a_time", lang, transcript)
    actions = [D._same_person(a, customers, transcript) for a in actions]
    _correct_the_waiting_one(actions, history)
    said_ids = [c["customer_id"] for c in people_said]
    if said_ids and len({c["name"].lower() for c in people_said}) == 1 and len(actions) == 1:
        # One customer was named, and the model still chose another one after it was told.
        if actions[0]["customer_ids"] and not set(said_ids) & set(actions[0]["customer_ids"]):
            actions[0]["customer_ids"] = said_ids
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
                whose = [by_id[i] for i in a["customer_ids"]]
                if len(actions) == 1 and a["intent"] != "change_amount":
                    if len(whose) > 1:
                        return {
                            "status": "needs_choice", "action": a["intent"], "amount": None, "note": a["note"],
                            "question_text": D._which(whose[0]["name"], [c.get("description", "") for c in whose]),
                            "candidates": [{**D._cust(c), "confirm_text": "", "target_entry": None, "balance_after": None}
                                           for c in whose],
                            "transcript": transcript, "lang": lang,
                        }
                    return _needs_amount(a, whose, lang, transcript)
                key = {"credit": "took", "payment": "gave"}.get(a["intent"], "change")
                return _say(key, lang, transcript, people=whose[:1], name=a["new_customer_name"], listen=True)
        if len(a["customer_ids"]) == 1 and a["amount"]:
            cid = a["customer_ids"][0]
            running[cid] = running.get(cid, get_balance(cid)) + (a["amount"] if a["intent"] == "credit" else -a["amount"])
    settled = [by_id[a["customer_ids"][0]] for a in actions
               if a["full"] and len(a["customer_ids"]) == 1 and (a["amount"] or 0) <= 0]
    if settled:
        return _say("nothing_due", lang, transcript, people=settled)

    if _against(actions, way) and len(actions[0]["customer_ids"]) == 1 and not actions[0]["full"]:
        return _say("took_or_gave", lang, transcript, people=[by_id[actions[0]["customer_ids"][0]]],
                    n=actions[0]["amount"], listen=True)

    def entry_of(cid):
        """The entry to change or cancel: the one that was looked up, the one with the amount said, or the newest."""
        entries = [e for e in get_entries(cid) if not e.get("voided")]
        wanted = actions[0]["entry_id"]
        match = next((e for e in entries if e["entry_id"] == wanted), None) if wanted else None
        if wanted.isdigit() and 1 <= int(wanted) <= min(10, len(entries)):
            match = entries[int(wanted) - 1]  # its number in PEOPLE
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
        # Gave more than they owe. The app asks if the rest was given back, or kept for next time.
        r["overpaid"] = True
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
