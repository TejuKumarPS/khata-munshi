import collections
import csv
import json
import os
import re
import statistics
import sys
import time

try:
    from dotenv import load_dotenv
    load_dotenv(override=True)
except ImportError:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [
    os.path.join(HERE, "..", "backend"),
    os.path.join(HERE, "..", "backend", "voice"),
]
os.environ.setdefault("BUCKET", "none")
os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
os.environ.setdefault("AWS_EC2_METADATA_DISABLED", "true")
from shared import db, llm
import decide as D
import lambda_function as voice

customers = json.load(open(os.path.join(HERE, "customers.json"), encoding="utf-8"))
FAKE_ENTRY = {
    "entry_id": "e1",
    "type": "credit",
    "amount": 100,
    "ts": "2026-01-01T00:00:00.000Z",
}


def entries_of(cid):
    """A short history that adds up to the balance, newest first."""
    balance = next(c["balance"] for c in customers if c["customer_id"] == cid)
    return [
        {"entry_id": f"{cid}-2", "type": "credit", "amount": 40, "note": "milk", "ts": "2026-12-18T06:00:00.000Z"},
        {"entry_id": f"{cid}-1", "type": "credit" if balance >= 40 else "payment", "amount": abs(balance - 40),
         "note": "", "ts": "2026-12-02T06:00:00.000Z"},
    ]


# The agent reads these customers instead of a database. Nothing here can save.
db.set_shop("eval")
db.list_customers = lambda: customers
db.entries_for = entries_of
db.balance = lambda cid: next(c["balance"] for c in customers if c["customer_id"] == cid)


def run(utterance, history=(), language=""):
    """The whole agent turn. EVAL_OLD=1 scores the older single answer instead."""
    if os.environ.get("EVAL_OLD"):
        return run_old(utterance)
    return voice.ask_agent({
        "customers": [{"id": c["customer_id"], "balance": c["balance"]} for c in customers],
        "history": list(history), "language": language,
    }, utterance)


def run_old(utterance):
    out = llm.interpret_entry(utterance, customers)
    return D.decide(out, customers, utterance, lambda cid: FAKE_ENTRY, lambda cid: 0)


def ids_of(r):
    if r["status"] in ("ready", "answer", "needs_amount") and r.get("customer"):
        return [r["customer"]["id"]]
    if r["status"] == "needs_choice":
        return sorted(c["id"] for c in r["candidates"])
    return []


def passed(exp, r):
    # Asking a short question is what "unclear" meant in the older sets.
    if r["status"] != exp["status"] and (exp["status"], r["status"]) not in (
            ("unclear", "say"), ("unclear", "needs_amount")):
        return False
    if exp.get("note") and exp["note"] not in (r.get("note") or "").lower():
        return False
    if exp.get("lang") and r.get("lang") != exp["lang"]:
        return False
    if exp.get("listen") is not None and r.get("listen") != exp["listen"]:
        return False
    if any(str(x).lower() not in r.get("text", "").lower() for x in exp.get("says") or []):
        return False
    if exp.get("action") and r.get("action") != exp["action"]:
        return False
    if sorted(exp.get("customer_ids") or []) != ids_of(r):
        return False
    if exp.get("amount") is not None and r.get("amount") != exp["amount"]:
        return False
    # Every entry in a two-entry sentence has to be right, and no extra ones may appear.
    more = [{"action": m["action"], "amount": m["amount"]} for m in r.get("more") or []]
    return more == (exp.get("more") or [])


def load(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        if path.endswith(".csv"):
            return [
                {"utterance": r["utterance"], "expect": {
                    "status": r["status"],
                    "action": r["action"] or None,
                    "customer_ids": [c for c in re.split(r"[;,\s]+", r["customer_ids"] or "") if c],
                    "amount": int(r["amount"]) if r["amount"] else None,
                }}
                for r in csv.DictReader(f) if r["utterance"]
            ]
        return [json.loads(line) for line in f if line.strip()]


def main(path):
    delay = float(os.environ.get("EVAL_DELAY", "0"))
    rows = load(path)
    times, models = [], collections.Counter()
    stats, fails = collections.defaultdict(lambda: [0, 0]), []
    for idx, row in enumerate(rows):
        if idx > 0 and delay > 0:
            time.sleep(delay)
        started = time.perf_counter()
        exp, r = row["expect"], run(row["utterance"], row.get("history") or ())
        times.append(time.perf_counter() - started)
        models[llm.last_call.get("model") or "none"] += 1
        cat = exp["status"] + ("/" + exp["action"] if exp.get("action") else "")
        stats[cat][1] += 1
        if passed(exp, r):
            stats[cat][0] += 1
        else:
            fails.append(
                f'- "{row["utterance"]}"  expected {json.dumps(exp, ensure_ascii=False)}'
                f'  got {r["status"]} {r.get("action")} {ids_of(r)} {r.get("amount")}'
            )
    ok = sum(v[0] for v in stats.values())
    total = sum(v[1] for v in stats.values())
    lines = [
        f"File: {os.path.basename(path)}",
        f"Exact match: {ok} of {total}",
        f"Seconds: median {statistics.median(times):.1f}, worst {max(times):.1f}",
        "Answered by: " + ", ".join(f"{m} {n}" for m, n in models.most_common()),
        "",
    ] + [f"{c}: {a} of {b}" for c, (a, b) in sorted(stats.items())]
    print("\n".join(lines))
    with open(os.path.join(HERE, "results.md"), "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n\n")
    with open(os.path.join(HERE, "failures.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(fails) + "\n")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "dev.jsonl"))
