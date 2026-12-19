import collections
import json
import os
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
from shared import llm
import decide as D

customers = json.load(open(os.path.join(HERE, "customers.json"), encoding="utf-8"))
FAKE_ENTRY = {
    "entry_id": "e1",
    "type": "credit",
    "amount": 100,
    "ts": "2026-01-01T00:00:00.000Z",
}


def run(utterance):
    out = llm.interpret_entry(utterance, customers)
    return D.decide(out, customers, utterance, lambda cid: FAKE_ENTRY, lambda cid: 0)


def ids_of(r):
    if r["status"] in ("ready", "answer"):
        return [r["customer"]["id"]]
    if r["status"] == "needs_choice":
        return sorted(c["id"] for c in r["candidates"])
    return []


def passed(exp, r):
    if r["status"] != exp["status"]:
        return False
    if exp.get("action") and r.get("action") != exp["action"]:
        return False
    if sorted(exp.get("customer_ids") or []) != ids_of(r):
        return False
    if exp.get("amount") is not None and r.get("amount") != exp["amount"]:
        return False
    return True


def main(path):
    delay = float(os.environ.get("EVAL_DELAY", "0"))
    rows = [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]
    stats, fails = collections.defaultdict(lambda: [0, 0]), []
    for idx, row in enumerate(rows):
        if idx > 0 and delay > 0:
            time.sleep(delay)
        exp, r = row["expect"], run(row["utterance"])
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
        "",
    ] + [f"{c}: {a} of {b}" for c, (a, b) in sorted(stats.items())]
    print("\n".join(lines))
    with open(os.path.join(HERE, "results.md"), "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n\n")
    with open(os.path.join(HERE, "failures.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(fails) + "\n")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "dev.jsonl"))
