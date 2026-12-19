"""
Runs without AWS or any key:
  pip install pytest boto3 "moto[dynamodb]" tzdata
  python -m pytest backend/tests
"""

import base64
import io
import json
import os
import sys
import urllib.error

import boto3
import pytest
from moto import mock_aws

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, ".."), os.path.join(HERE, "..", "voice")]
os.environ.update(
    AWS_ACCESS_KEY_ID="test", AWS_SECRET_ACCESS_KEY="test", AWS_DEFAULT_REGION="ap-south-1",
    BUCKET="test", DEMO_KEY="test-key", MODEL_ID="", BEDROCK_MODEL_ID="",
)
for n in (1, 2, 3):
    os.environ[f"FALLBACK{n}_KEY"] = ""

import decide as D  # noqa: E402
import lambda_function as voice  # noqa: E402
import stt  # noqa: E402
from shared import db, llm, seed_data  # noqa: E402
from shared.names import latin  # noqa: E402


@pytest.fixture
def shop():
    with mock_aws():
        ddb = boto3.client("dynamodb", region_name="ap-south-1")

        def table(name, *keys, **more):
            ddb.create_table(
                TableName=name, BillingMode="PAY_PER_REQUEST",
                KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in zip(keys, ("HASH", "RANGE"))],
                AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in keys], **more,
            )

        table(db.CUSTOMERS_TABLE, "customer_id")
        table(db.ENTRIES_TABLE, "customer_id", "ts")
        table(db.REMINDERS_TABLE, "customer_id")
        table(db.SUMMARIES_TABLE, "date")
        table(db.SHOPS_TABLE, "shop_id")
        db.set_shop("demo")
        seed_data.reset(True)
        voice._kept.clear()
        yield


def same_as_entries(cid):
    """The running total must always equal the sum of the entries."""
    assert db.balance(cid) == db._net(db.entries_for(cid))
    return db.balance(cid)


# ---------------------------------------------------------------- saving

def test_credit_payment_change_cancel(shop):
    assert db.balance("c001") == 450  # no running total yet
    assert db.save_entry({"action": "credit", "customer_id": "c001", "amount": 200})["balance"] == 650
    assert "balance" in db.get_customer("c001")
    paid = db.save_entry({"action": "payment", "customer_id": "c001", "amount": 50})
    assert paid["balance"] == same_as_entries("c001") == 600
    changed = db.save_entry(
        {"action": "change_amount", "customer_id": "c001", "amount": 70, "entry_id": paid["entry_id"]})
    assert changed["balance"] == same_as_entries("c001") == 580
    gone = db.save_entry({"action": "cancel_last", "customer_id": "c001", "entry_id": changed["entry_id"]})
    assert gone["balance"] == same_as_entries("c001") == 650
    with pytest.raises(ValueError):  # the same cancel again must not remove another entry
        db.save_entry({"action": "cancel_last", "customer_id": "c001", "entry_id": changed["entry_id"]})
    assert same_as_entries("c001") == 650
    assert next(r for r in db.list_ledger() if r["customer_id"] == "c001")["balance"] == 650


def test_several_at_once(shop):
    r = db.save_entry({"request_id": "r1", "entries": [
        {"action": "credit", "customer_id": "c003", "amount": 100, "note": "rice"},
        {"action": "payment", "customer_id": "c003", "amount": 50},
        {"action": "payment", "customer_id": "c006", "amount": 40},
    ]})
    assert [x["balance"] for x in r["results"]] == [350, 350, 600]
    assert same_as_entries("c003") == 350 and same_as_entries("c006") == 600
    newest = db.entries_for("c003")[:2]
    assert [e["type"] for e in newest] == ["payment", "credit"]


def test_all_or_nothing(shop):
    before = len(db.entries_for("c003"))
    for bad in ({"action": "credit", "customer_id": "nobody", "amount": 5},
                {"action": "credit", "customer_id": "c003", "amount": 0},
                {"action": "cancel_last", "customer_id": "c003"}):
        with pytest.raises(ValueError):
            db.save_entry({"entries": [{"action": "credit", "customer_id": "c003", "amount": 100}, bad]})
    assert len(db.entries_for("c003")) == before and same_as_entries("c003") == 300


def test_same_request_is_saved_once(shop):
    body = {"action": "credit", "customer_id": "c008", "amount": 10, "request_id": "abc"}
    first = db.save_entry(body)
    assert db.save_entry(body) == first
    assert same_as_entries("c008") == 960


def test_two_saves_at_the_same_time(shop, monkeypatch):
    """Another save lands between this one's read and its write."""
    real, once = db._ddb.meta.client.transact_write_items, [True]

    def slow(**kw):
        if once.pop() if once else False:
            db.save_entry({"action": "credit", "customer_id": "c009", "amount": 7})
        return real(**kw)

    monkeypatch.setattr(db._ddb.meta.client, "transact_write_items", slow)
    assert db.save_entry({"action": "credit", "customer_id": "c009", "amount": 5})["balance"] == 232
    assert same_as_entries("c009") == 232


def test_reset_starts_the_totals_again(shop):
    db.save_entry({"action": "credit", "customer_id": "c001", "amount": 200})
    seed_data.reset(True)
    assert same_as_entries("c001") == 450


def test_names_are_saved_in_english(shop):
    made = db.add_customer({"name": "किरण"})
    saved = db.get_customer(made["customer_id"])
    assert (made["name"], saved["name"], saved["name_hi"]) == ("Kiran", "Kiran", "किरण")
    assert latin("राम Sharma") == "Ram Sharma" and latin("McDonald") == "McDonald"


# ---------------------------------------------------------------- deciding

CUSTOMERS = [
    {"customer_id": c[0], "name": c[1], "name_hi": c[2], "description": c[3]} for c in seed_data.SEED_CUSTOMERS
]
LAST = {"entry_id": "e1", "type": "credit", "amount": 100, "ts": "t"}


def decide(*actions, text="text"):
    actions = [llm._action(dict(a), CUSTOMERS) for a in actions]
    return D.decide({"actions": actions}, CUSTOMERS, text, lambda c: LAST, lambda c: 10)


def act(intent, amount=None, who=(), **more):
    return {"intent": intent, "amount": amount, "customer_ids": list(who), **more}


def test_two_actions_for_someone_new():
    r = decide(act("payment", 50, new_customer_name="किरण"),
               act("credit", 100, new_customer_name="Kiran", note="सामान"))
    assert (r["status"], r["action"], r["amount"], r["new_customer_name"]) == ("needs_new_customer", "credit", 100, "Kiran")
    assert r["note"] == "saman" and r["more"] == [{"action": "payment", "amount": 50, "note": ""}]


def test_two_actions_for_one_customer():
    r = decide(act("credit", 100, ["c003"], note="groceries"), act("payment", 50, ["c003"]))
    assert r["status"] == "ready" and r["balance_after"] == 60 and len(r["more"]) == 1
    assert r["readback_text"] == "Got it. Sunita took 100 rupees of groceries and paid back 50. Shall I save it?"


def test_two_actions_which_ramesh():
    r = decide(act("credit", 100, ["c001", "c002"]), act("payment", 50, ["c002", "c001"]))
    assert r["status"] == "needs_choice" and [c["balance_after"] for c in r["candidates"]] == [60, 60]
    assert len(r["more"]) == 1


def test_two_customers():
    r = decide(act("credit", 100, ["c003"]), act("payment", 50, ["c006"]))
    assert r["status"] == "ready" and r["customer"]["id"] == "c003" and r["more"][0]["customer"]["id"] == "c006"
    assert (r["balance_after"], r["more"][0]["balance_after"]) == (110, -40)
    assert r["readback_text"] == "Got it. Sunita took 100 rupees and Aslam paid back 50 rupees. Shall I save it?"


def test_asks_for_one_at_a_time():
    for pair in ((act("credit", 100, ["c003"]), act("cancel_last", None, ["c003"])),
                 (act("credit", 100, ["c003"]), act("payment", 50, ["c001", "c002"])),
                 (act("credit", 100, ["c003"]), act("credit", 50, new_customer_name="Kiran"))):
        r = decide(*pair)
        assert (r["status"], r["readback_text"]) == ("unclear", D.T_ONE_AT_A_TIME)
    assert decide()["status"] == "unclear"
    assert decide(act("credit", 100, ["c003"]), act("payment", None, ["c003"]))["status"] == "unclear"


def test_someone_called_new_who_is_not():
    assert decide(act("credit", 100, new_customer_name="Ramesh"))["status"] == "needs_choice"
    assert decide(act("credit", 100, new_customer_name="Ramesh"), text="Naya customer Ramesh 100")["status"] == "needs_new_customer"


def test_the_older_single_answer_still_works():
    r = D.decide(act("credit", 100, ["c003"]), CUSTOMERS, "text", lambda c: LAST, lambda c: 10)
    assert r["status"] == "ready" and "more" not in r


# ---------------------------------------------------------------- the model chain and Whisper

def http_error(code, wait=None):
    return urllib.error.HTTPError("u", code, "no", {"retry-after": wait} if wait else {}, io.BytesIO(b"{}"))


@pytest.fixture
def keys(monkeypatch):
    monkeypatch.setenv("FALLBACK1_KEY", "gsk_test")
    monkeypatch.setenv("FALLBACK2_KEY", "AIzatest")
    monkeypatch.setenv("FALLBACK2_MODEL", "gemini-x")
    llm._resting.clear()
    stt._busy_until = 0.0
    sent = []

    def reply(answers):
        left = list(answers)

        def urlopen(req, timeout):
            sent.append((req, timeout))
            answer = left.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return io.BytesIO(json.dumps(answer).encode())

        monkeypatch.setattr(urllib.request, "urlopen", urlopen)
        return sent

    return reply


def groq(text):
    return {"choices": [{"message": {"content": text}}]}


def gemini(text):
    return {"candidates": [{"content": {"parts": [{"text": text}]}}]}


def test_a_busy_model_is_skipped_until_it_is_ready(keys):
    sent = keys([http_error(429, "40"), gemini('{"actions": []}'), gemini('{"actions": []}')])
    llm._converse("json", "x", as_json=True)
    assert llm.last_call["provider"] == "gemini"
    llm._converse("json", "x", as_json=True)
    assert [("groq" in r.full_url) for r, _ in sent] == [True, False, False]
    assert all(t <= llm.CALL_S for _, t in sent) and "key=" not in sent[1][0].full_url


def test_short_answers_use_the_small_model(keys):
    sent = keys([groq('{"answer": "yes"}'), groq("{}")])
    assert voice.yesno("theek hai kar do likh do bhai")["status"] in ("yes",)
    assert voice.yesno("chalega")["status"] in ("yes", "unclear")
    assert json.loads(sent[0][0].data)["model"] == llm.FAST_MODEL


CLIP = base64.b64encode(b"x" * 5000).decode()
HEARD = {"text": " Suresh took 200", "language": "english",
         "segments": [{"text": " Suresh took 200", "no_speech_prob": 0.01, "avg_logprob": -0.2, "compression_ratio": 1}]}


def test_whisper(keys):
    sent = keys([HEARD, {"text": "سریش نے دو سو", "language": "urdu"}, {"text": "सुरेश ने दो सौ", "language": "hindi"}])
    assert stt.transcribe(CLIP, "webm", CUSTOMERS) == {"transcript": "Suresh took 200", "language": "english"}
    body = sent[0][0].data
    assert b"Ramesh, Sunita" in body and b'name="language"' not in body
    assert stt.transcribe(CLIP, "webm", CUSTOMERS)["transcript"] == "सुरेश ने दो सौ"
    assert stt.transcribe(base64.b64encode(b"x").decode(), "webm", CUSTOMERS)["transcript"] == ""


def test_whisper_hears_words_in_silence():
    prompt = stt.hint(CUSTOMERS)
    quiet = {"segments": [{"text": "Ramesh", "no_speech_prob": 0.9, "avg_logprob": -1.1}]}
    for data in ({"text": ""}, {"text": "Thank you."}, {"text": "dal, atta, chawal, cheeni"}, quiet):
        assert stt.clean(data, prompt) == ""
    assert stt.clean({"text": "रमेश ने सौ दिए।"}, prompt) == "रमेश ने सौ दिए।"
    assert stt.clean({"text": "Dal, atta"}, prompt) == "Dal, atta"


def test_whisper_route_hands_over_to_transcribe(shop, keys):
    sent = keys([http_error(429, "20")])
    event = {"rawPath": "/voice/whisper", "requestContext": {"http": {"method": "POST"}},
             "headers": {"x-demo-key": "test-key"}, "body": json.dumps({"audio": CLIP, "ext": "webm"})}
    assert voice.lambda_handler(event, None)["statusCode"] == 503
    assert voice.lambda_handler(event, None)["statusCode"] == 503
    assert len(sent) == 1  # the second clip does not even ask


def test_customers_are_kept_for_a_minute(shop, monkeypatch):
    reads = []
    real = db.list_customers
    monkeypatch.setattr(db, "list_customers", lambda: reads.append(1) or real())
    ids = [c["customer_id"] for c in voice.shop_customers()]
    voice.shop_customers(ids)
    assert len(reads) == 1
    new = db.add_customer({"name": "Kiran"})["customer_id"]
    assert new in [c["customer_id"] for c in voice.shop_customers([*ids, new])]
    assert len(reads) == 2
