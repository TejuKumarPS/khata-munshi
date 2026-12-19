import json
import os
import sys

try:
    from dotenv import load_dotenv
    load_dotenv(override=True)
except ImportError:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "backend"))
from shared import llm  # MODEL_ID or BEDROCK_MODEL_ID must be set in env / .env

customers = json.load(open(os.path.join(HERE, "customers.json"), encoding="utf-8"))
path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "dev.jsonl")


def exp_intent(e):
    s, a = e["status"], e.get("action")
    if s == "answer":
        return "query_balance"
    if s == "needs_new_customer":
        return "credit"
    if s == "unclear":
        return "unclear"
    if s == "needs_choice" and not a:
        return "query_balance"
    return a


rows = [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]
ok = 0
for row in rows:
    e = row["expect"]
    out = (llm.interpret_entry(row["utterance"], customers).get("actions") or [{}])[0]
    good = (
        out.get("intent") == exp_intent(e)
        and sorted(out.get("customer_ids") or []) == sorted(e.get("customer_ids") or [])
        and (e.get("amount") is None or out.get("amount") == e["amount"])
    )
    ok += good
    if not good:
        print(
            "FAIL:",
            row["utterance"],
            "| expected",
            exp_intent(e),
            e.get("customer_ids"),
            e.get("amount"),
            "| got",
            out,
        )
print(f"{ok} of {len(rows)}")
