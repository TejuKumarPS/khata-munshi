import re

T_UNCLEAR = "Sorry, I did not catch that. Please say it again."
T_NOT_FOUND = "That name is not in the ledger."
T_NO_ENTRY = "There is no entry for this customer."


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


def _label(c):
    return "{}, {}".format(c["name"], c.get("description", "")).strip(", ")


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


def _ready(action, c, amount, note, transcript, get_latest, get_balance):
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
    if action == "credit":
        text = "{}. {} rupees credit. Is that correct?".format(_label(c), amount)
    elif action == "payment":
        text = "{}. {} rupees paid back. Is that correct?".format(_label(c), amount)
    elif action == "change_amount":
        text = "Change the last entry for {} from {} to {} rupees?".format(
            _label(c), target["amount"], amount
        )
    else:
        text = "Cancel the last entry for {}?".format(_label(c))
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


def decide(out, customers, transcript, get_latest, get_balance):
    by_id = {c["customer_id"]: c for c in customers}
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
                "readback_text": "New customer {}. Add {} rupees credit?".format(
                    name, amount
                ),
                "transcript": transcript,
            }
        return {**unclear, "readback_text": T_NOT_FOUND}

    if intent == "query_balance":
        def answer(c):
            return "{} owes {} rupees in total.".format(
                _label(c), get_balance(c["customer_id"])
            )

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
                _ready(intent, by_id[i], amount, note, transcript, get_latest, get_balance),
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
    descs = " or ".join(c.get("description", "") for c, _ in options)
    return {
        "status": "needs_choice",
        "action": intent,
        "amount": amount,
        "note": note,
        "question_text": "Which {}? {}?".format(who, descs),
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
