import json
import os
import re

import boto3
from botocore.config import Config

MODEL_ID = os.environ.get("MODEL_ID") or os.environ.get("BEDROCK_MODEL_ID", "")
BEDROCK_REGION = os.environ.get("BEDROCK_REGION", "ap-south-1")
_client = boto3.client(
    "bedrock-runtime",
    region_name=BEDROCK_REGION,
    config=Config(retries={"max_attempts": 5, "mode": "adaptive"}, read_timeout=30),
)

INTERPRET_SYSTEM = """You turn one spoken sentence from an Indian kirana shopkeeper into a ledger action.
The sentence is Hinglish (Hindi and English mixed), written in Latin or Devanagari letters, and may contain speech-to-text mistakes.

Return ONLY one JSON object and no other text:
{"intent": "credit|payment|change_amount|cancel_last|query_balance|unclear",
 "customer_ids": [],
 "new_customer_name": null,
 "amount": null,
 "note": ""}

Meaning of intent:
- credit: the customer took goods on credit (udhaar liya, udhaar likh do, baaki likho, le gaye).
- payment: the customer paid money back (wapas diye, de diye, chuka diye, jama kiye, paisa aaya).
- change_amount: the last entry had a wrong amount and the correct amount is stated (pehle wala galat tha 300 tha, 200 nahi 300 likho).
- cancel_last: remove the last entry (woh entry hata do, galti se likh diya, cancel kar do).
- query_balance: asks how much a customer owes (kitna baaki hai, kitna dena hai, hisaab batao).
- unclear: anything else, or no usable customer name, or an amount is needed but missing.

customer_ids: choose only from the CUSTOMERS list in the user message. Return every customer who could be the person spoken about. If the name is spoken with no other identifying word and several customers share it, return all of their ids. If the sentence has a word that matches one description (dairy wala, bhaiya, aunty, tailor), return only that customer. If nobody matches, return [] and put the spoken name in new_customer_name.

amount: whole rupees as a number. Convert spoken numbers: ek 1, do 2, teen 3, char 4, paanch 5, chhe 6, saat 7, aath 8, nau 9, das 10, sau 100, do sau 200, dhai sau 250, teen sau 300, dedh sau 150, saade teen sau 350, paanch sau 500, hazaar 1000, dedh hazaar 1500, do hazaar 2000, and any other Hindi number word you know. Ignore the words rupaye, rupees, rs and the symbol ₹. Use null when no amount is spoken.

note: the goods in one or two words if mentioned (chai patti, doodh), otherwise an empty string.

Never invent customers or ids. Never guess an amount."""

CHOOSE_SYSTEM = """A shopkeeper was asked which customer they meant. They answered with a short phrase in Hinglish or English.
Return ONLY one JSON object: {"customer_id": "<id from the list or null>"}.
Match by description words (dairy wala, bhaiya, B-block) or by position (pehla or pehle wala or first = first, doosra or dusra or second = second, teesra or third = third). Return null if the answer fits none of them."""

REMINDER_SYSTEM = """You write a short payment reminder in simple English from a kirana shopkeeper to a customer.
Two short sentences. Polite and respectful. Start with the customer's name. Mention the exact amount in rupees using digits. No threats. No emojis.
If days is 14 or more, be slightly firmer but still respectful. Reply with the message only."""


def _converse(system, user, max_tokens=300):
    model_id = MODEL_ID or os.environ.get("MODEL_ID") or os.environ["BEDROCK_MODEL_ID"]
    r = _client.converse(
        modelId=model_id,
        system=[{"text": system}],
        messages=[{"role": "user", "content": [{"text": user}]}],
        inferenceConfig={"maxTokens": max_tokens, "temperature": 0},
    )
    return r["output"]["message"]["content"][0]["text"]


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


def interpret_entry(transcript, customers):
    user = f"CUSTOMERS:\n{_customer_lines(customers)}\n\nSENTENCE: {transcript}"
    try:
        out = _json(_converse(INTERPRET_SYSTEM, user))
    except Exception as e:
        print("interpret error", repr(e))
        return {
            "intent": "unclear",
            "customer_ids": [],
            "new_customer_name": None,
            "amount": None,
            "note": "",
        }
    known = {c["customer_id"] for c in customers}
    out["customer_ids"] = [i for i in (out.get("customer_ids") or []) if i in known]
    return out


def choose_customer(transcript, candidates):
    lines = "\n".join(
        f'{c["id"]} | {c["name"]} | {c.get("description", "")}' for c in candidates
    )
    try:
        out = _json(
            _converse(CHOOSE_SYSTEM, f"CANDIDATES:\n{lines}\n\nANSWER: {transcript}", 100)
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
