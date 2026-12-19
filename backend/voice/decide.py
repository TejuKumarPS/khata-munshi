import re

# The app speaks its own sentences (frontend/src/lib/sentences.ts). Keep these in the same words.
T_UNCLEAR = "Sorry, I missed that. Could you say it once more?"
T_NOT_FOUND = "I can't find that name in your khata."
T_ONE_AT_A_TIME = "Sorry, could you say those one at a time?"
T_NO_ENTRY = "There's no entry to change there yet."

PLACE = re.compile(r"\b(block|floor|building|flat|gali|road|colony|nagar|ghar|shop|dukaan|dukan)\b", re.I)
WALA = re.compile(r"\s+(wala|wali|wale|waala|waali)$", re.I)


def _phone(v):
    if not v:
        return None
    digits = re.sub(r"\D", "", str(v))
    if re.fullmatch(r"[6-9]\d{9}", digits):
        return f"+91{digits}"
    return None


def _cust(c):
    return {
        "id": c["customer_id"],
        "name": c["name"],
        "description": c.get("description", ""),
    }


def _rupees(n):
    return "1 rupee" if n == 1 else f"{n} rupees"


def _label(c, shared):
    """Just the name, unless someone else in the shop has it too."""
    about = c.get("description", "")
    return f"{c['name']}, {about}" if shared and about else c["name"]


def _hint(about):
    """The shortest way to point at someone: "the dairy one", "the one from B-block"."""
    parts = [p.strip() for p in about.split(",") if p.strip()]
    place = next((p for p in parts if PLACE.search(p)), None)
    if place:
        return f"the one from {place}"
    work = next((p for p in parts if WALA.search(p)), None)
    return "the {} one".format(WALA.sub("", work)) if work else f"the {parts[-1]}"


def _which(name, abouts):
    abouts = [a for a in abouts if a]
    hints = [_hint(a) for a in abouts]
    if len(set(hints)) < len(hints):
        hints = abouts
    return f"Which {name}: {', or '.join(hints)}?" if hints else f"Which {name}?"


def _owes(label, shared, bal):
    who = f"{label}," if shared else label
    if bal > 0:
        return f"{who} owes {_rupees(bal)} in total."
    if bal < 0:
        return f"{who} has paid {_rupees(-bal)} in advance."
    return f"{who} is all settled." if shared else f"{who}'s all settled."


def _readback(action, label, shared, amount, note, target):
    who = f"{label}," if shared else label
    if action == "credit":
        # A long note would make the sentence hard to follow.
        of = f" of {note}" if note and len(note.split()) <= 3 else ""
        return f"Got it. {who} took {_rupees(amount)}{of} on credit. Shall I save it?"
    if action == "payment":
        return f"Okay, {who} paid back {_rupees(amount)}. Save it?"
    was = _rupees(target["amount"])
    if action == "change_amount":
        if shared:
            return f"{label}: change the last entry from {target['amount']} to {_rupees(amount)}?"
        return f"Change {label}'s last entry from {target['amount']} to {_rupees(amount)}?"
    return f"{label}: remove the last entry of {was}?" if shared else f"Remove {label}'s last entry of {was}?"


def _did(action, amount, note, bare):
    n = str(amount) if bare else _rupees(amount)
    if action == "payment":
        return f"paid back {n}"
    return f"took {n}" + (f" of {note}" if note and len(note.split()) <= 3 else "")


def _readback_many(lines):
    """lines: (label, shared, action, amount, note). Says each name once."""
    said, last = [], None
    for label, shared, action, amount, note in lines:
        did = _did(action, amount, note, bare=last == label and not note)
        said.append(did if last == label else f"{label}, {did}" if shared else f"{label} {did}")
        last = label
    return f"Got it. {', '.join(said[:-1])} and {said[-1]}. Shall I save it?"


def _int(v):
    try:
        return int(v) if v is not None and float(v) == int(float(v)) else None
    except (TypeError, ValueError):
        return None


def _balance_after(action, bal, amount, target):
    if action == "credit":
        return bal + amount
    if action == "payment":
        return bal - amount
    sign = 1 if target["type"] == "credit" else -1
    if action == "change_amount":
        return bal + sign * (amount - target["amount"])
    return bal - sign * target["amount"]


def _ready(action, c, amount, note, transcript, get_latest, get_balance, shared):
    target = None
    if action in ("change_amount", "cancel_last"):
        e = get_latest(c["customer_id"])
        if not e:
            return None
        target = {
            "entry_id": e["entry_id"],
            "type": e["type"],
            "amount": int(e["amount"]),
            "ts": e["ts"],
        }
    text = _readback(action, _label(c, shared), shared, amount, note, target)
    bal = get_balance(c["customer_id"])
    return {
        "status": "ready",
        "action": action,
        "customer": _cust(c),
        "amount": amount,
        "note": note,
        "target_entry": target,
        "balance_after": _balance_after(action, bal, amount or 0, target),
        "readback_text": text,
        "transcript": transcript,
    }


NEW = re.compile(r"\b(naya|naye|nayi|new)\b|नया|नई|नये|नए", re.I)


def _same_person(a, customers, transcript):
    """The model sometimes calls someone new who is already in the khata."""
    name = (a.get("new_customer_name") or "").strip().lower()
    if a.get("customer_ids") or not name or a.get("new_customer_description") or NEW.search(transcript):
        return a
    ids = [c["customer_id"] for c in customers if name in (c["name"].strip().lower(), c.get("name_hi", "").strip())]
    return {**a, "customer_ids": ids}


def _is_shared(c, customers):
    name = c["name"].strip().lower()
    return bool(c.get("description")) and sum(o["name"].strip().lower() == name for o in customers) > 1


def _line(a):
    return {"action": a["intent"], "amount": _int(a["amount"]), "note": a.get("note") or ""}


def _signed(line):
    return line["amount"] if line["action"] == "credit" else -line["amount"]


def decide(out, customers, transcript, get_latest, get_balance):
    """
    out: {"actions": [...]}, or one action on its own. When one sentence holds several entries, the
    first is the answer as usual and the others are in "more".
    """
    actions = out["actions"] if "actions" in out else [out]
    actions = [_same_person(a, customers, transcript) for a in actions]
    unclear = {"status": "unclear", "readback_text": T_UNCLEAR, "transcript": transcript}
    if not actions:
        return unclear
    if len(actions) == 1:
        return _decide_one(actions[0], customers, transcript, get_latest, get_balance)

    one_at_a_time = {**unclear, "readback_text": T_ONE_AT_A_TIME}
    if len(actions) > 4 or any(a.get("intent") not in ("credit", "payment") for a in actions):
        return one_at_a_time
    if any((_int(a.get("amount")) or 0) <= 0 for a in actions):
        return unclear

    def who(a):
        return tuple(sorted(a.get("customer_ids") or [])) or (a.get("new_customer_name") or "").strip().lower()

    if len({who(a) for a in actions}) == 1:
        # Goods first, so a new customer's account opens with what they took.
        first, *rest = sorted(actions, key=lambda a: a["intent"] != "credit")
        r = _decide_one(first, customers, transcript, get_latest, get_balance)
        if r["status"] == "unclear":
            return r
        r["more"] = [_line(a) for a in rest]
        net = sum(_signed(m) for m in r["more"])

        def say(c, shared):
            label = _label(c, shared)
            return _readback_many(
                [(label, shared, m["action"], m["amount"], m["note"]) for m in [_line(first), *r["more"]]]
            )

        if r["status"] == "ready":
            r["balance_after"] += net
            r["readback_text"] = say(r["customer"], _is_shared(r["customer"], customers))
        elif r["status"] == "needs_choice":
            for c in r["candidates"]:
                c["balance_after"] += net
                c["confirm_text"] = say(c, _is_shared(c, customers))
        return r

    if any(len(a.get("customer_ids") or []) != 1 for a in actions):
        return one_at_a_time
    by_id = {c["customer_id"]: c for c in customers}
    totals, lines, said = {}, [], []
    for a in actions:
        c, m = by_id[a["customer_ids"][0]], _line(a)
        cid = c["customer_id"]
        totals[cid] = (totals[cid] if cid in totals else get_balance(cid)) + _signed(m)
        lines.append({**m, "customer": _cust(c), "balance_after": totals[cid]})
        shared = _is_shared(c, customers)
        said.append((_label(c, shared), shared, m["action"], m["amount"], m["note"]))
    return {
        "status": "ready",
        **lines[0],
        "target_entry": None,
        "more": lines[1:],
        "readback_text": _readback_many(said),
        "transcript": transcript,
    }


def _decide_one(out, customers, transcript, get_latest, get_balance):
    by_id = {c["customer_id"]: c for c in customers}

    def is_shared(c):
        return _is_shared(c, customers)

    intent = out.get("intent", "unclear")
    ids = [i for i in (out.get("customer_ids") or []) if i in by_id]
    amount = _int(out.get("amount"))
    note = out.get("note") or ""
    unclear = {"status": "unclear", "readback_text": T_UNCLEAR, "transcript": transcript}

    if intent not in ("credit", "payment", "change_amount", "cancel_last", "query_balance"):
        return unclear
    if intent in ("credit", "payment", "change_amount") and (not amount or amount <= 0):
        return unclear
    if not ids:
        name = out.get("new_customer_name")
        if intent == "credit" and name:
            desc = (out.get("new_customer_description") or "").strip() or None
            phone = _phone(out.get("new_customer_phone"))
            return {
                "status": "needs_new_customer",
                "action": "credit",
                "new_customer_name": name,
                "new_customer_description": desc,
                "new_customer_phone": phone,
                "amount": amount,
                "note": note,
                "readback_text": (
                    f"{name}'s new here. Add them with {_rupees(amount)} on credit?"
                    if phone
                    else f"{name}'s new here. Want to add their number?"
                ),
                "transcript": transcript,
            }
        return {**unclear, "readback_text": T_NOT_FOUND}

    if intent == "query_balance":
        def answer(c):
            shared = is_shared(c)
            return _owes(_label(c, shared), shared, get_balance(c["customer_id"]))

        if len(ids) == 1:
            c = by_id[ids[0]]
            return {
                "status": "answer",
                "customer": _cust(c),
                "balance": get_balance(c["customer_id"]),
                "readback_text": answer(c),
                "transcript": transcript,
            }
        options = [(by_id[i], {"readback_text": answer(by_id[i])}) for i in ids]
    else:
        options = [
            (
                by_id[i],
                _ready(intent, by_id[i], amount, note, transcript, get_latest, get_balance, is_shared(by_id[i])),
            )
            for i in ids
        ]
        options = [(c, r) for c, r in options if r]
        if not options:
            return {**unclear, "readback_text": T_NO_ENTRY}
        if len(ids) == 1 or len(options) == 1:
            return options[0][1]

    same_name = len({c["name"] for c, _ in options}) == 1
    who = options[0][0]["name"] if same_name else "customer"
    return {
        "status": "needs_choice",
        "action": intent,
        "amount": amount,
        "note": note,
        "question_text": _which(who, [c.get("description", "") for c, _ in options]),
        "candidates": [
            {
                **_cust(c),
                "confirm_text": r["readback_text"],
                "target_entry": r.get("target_entry"),
                "balance_after": r.get("balance_after"),
            }
            for c, r in options
        ],
        "transcript": transcript,
    }
