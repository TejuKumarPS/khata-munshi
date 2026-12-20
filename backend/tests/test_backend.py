"""
Runs without AWS or any key:
  pip install pytest boto3 "moto[dynamodb]" tzdata
  python -m pytest backend/tests
"""

import base64
import importlib.util
import io
import json
import os
import sys
import urllib.error
from datetime import datetime, timezone

import boto3
import pytest
from moto import mock_aws

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, ".."), os.path.join(HERE, "..", "voice")]
sys.path.append(os.path.join(HERE, "..", "data"))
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
from small_shop import TEST_SHOP  # noqa: E402

SAMPLE_SHOP = seed_data.SAMPLE_SHOP


@pytest.fixture
def shop(monkeypatch):
    monkeypatch.setattr(seed_data, "SAMPLE_SHOP", TEST_SHOP)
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


def test_sample_shop(shop, monkeypatch):
    """What "Load sample customers" gives a new shop, whatever the date."""
    monkeypatch.setattr(seed_data, "SAMPLE_SHOP", SAMPLE_SHOP)
    app_copy = os.path.join(HERE, "..", "..", "frontend", "src", "sample-shop.json")
    with open(app_copy, encoding="utf-8") as f:
        assert json.load(f) == SAMPLE_SHOP
    for now in (None, datetime(2026, 12, 20, 12, tzinfo=timezone.utc), datetime(2027, 1, 1, 1, tzinfo=timezone.utc),
                datetime(2027, 3, 1, 4, tzinfo=timezone.utc)):
        made = seed_data.reset(True, now)
        customers = db.list_customers()
        assert made["customers"] == len(customers) == 18
        assert len({c["phone"] for c in customers if c.get("phone")}) == 9
        assert not {"Ramesh", "Sunita", "Aslam", "Vikram"} & {c["name"] for c in customers}
        end = now or datetime.now(timezone.utc)
        for c in customers:
            rows = list(reversed(db.entries_for(c["customer_id"])))
            assert all(db.parse_iso_utc(e["ts"]) <= end for e in rows) and db.balance(c["customer_id"]) == db._net(rows)
            if c["name"] in ("Kavita", "Venkatesh", "Fatima"):
                firsts = [i for i, e in enumerate(rows) if e["type"] == "payment"]
                assert firsts and all(rows[i]["day"].endswith("-01") for i in firsts)
                assert all(db._net(rows[:i + 1]) == 0 for i in firsts)
    seed_data.reset(True)
    rows = db.list_ledger()
    assert (rows[0]["name"], int(rows[0]["balance"])) == ("Gurpreet", 4480)
    assert [(r["name"], int(r["balance"])) for r in rows if r["balance"] < 0] == [("Mary", -60)]
    assert sorted(r["name"] for r in rows if r["overdue"]) == ["Harish", "Iqbal", "Manju", "Shanta"]
    assert all(r["days_since_last_entry"] >= 21 for r in rows if r["overdue"])


def test_names_are_saved_in_english(shop):
    made = db.add_customer({"name": "किरण"})
    saved = db.get_customer(made["customer_id"])
    assert (made["name"], saved["name"], saved["name_hi"]) == ("Kiran", "Kiran", "किरण")
    assert latin("राम Sharma") == "Ram Sharma" and latin("McDonald") == "McDonald"


# ---------------------------------------------------------------- deciding

CUSTOMERS = [
    {"customer_id": c["id"], "name": c["name"], "name_hi": c["name_hi"], "description": c["description"]} for c in TEST_SHOP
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


# ---------------------------------------------------------------- the agent

def called(name, args, **more):
    call = {"id": "t1", "type": "function", "function": {"name": name, "arguments": json.dumps(args)}, **more}
    return {"choices": [{"message": {"role": "assistant", "tool_calls": [call]}}]}


def proposed(*entries, reply="", **more):
    return called("propose", {"entries": list(entries), "reply_text": reply, "reply_language": "en", **more})


def entry(action, who, amount=None, **more):
    return {"action": action, "customer_ids": who, **({"amount": amount} if amount else {}), **more}


def ask(text, **more):
    sent = [{"id": c["customer_id"], "balance": 1} for c in CUSTOMERS]
    return voice.interpret({"transcript": text, "customers": sent, **more})


def test_agent_full_balance_comes_from_the_database(shop, keys):
    sent = keys([proposed(entry("payment", ["c005"], 999, full_balance=True), reply="Got it, Priya paid 180. Save it?")])
    r = ask("Priya has paid all the money and finished it")
    assert (r["status"], r["action"], r["amount"], r["balance_after"]) == ("ready", "payment", 180, 0)
    assert r["reply"] == "Got it, Priya paid 180. Save it?" and r["lang"] == "en"
    body = json.loads(sent[0][0].data)
    assert body["model"] == "openai/gpt-oss-120b" and body["tool_choice"] == "required"


def test_agent_two_full_payments(shop, keys):
    keys([proposed(entry("payment", ["c011"], full_balance=True), entry("payment", ["c006"], full_balance=True),
                   reply="Got it, Pooja and Aslam paid everything. Save it?")])
    r = ask("Pooja and Aslam have given all their amount")
    assert (r["amount"], r["more"][0]["amount"], r["more"][0]["customer"]["id"]) == (500, 640, "c006")
    assert "reply" not in r  # it leaves out the amounts on the card


def test_agent_looks_things_up_and_falls_back(shop, keys):
    last = db.latest_entry("c009")
    sent = keys([http_error(503), called("get_last_entries", {"customer_id": "c009", "n": 3}, extra_content={"s": 1}),
                 proposed(entry("cancel_last", ["c009"], entry_id=last["entry_id"]), reply="Kamla ki entry hata doon?")])
    r = ask("Kamla ki entry hata do")
    assert (r["action"], r["target_entry"]["entry_id"], r["lang"]) == ("cancel_last", last["entry_id"], "hinglish")
    again = json.loads(sent[2][0].data)["messages"]
    assert again[2]["tool_calls"][0]["extra_content"] == {"s": 1} and last["entry_id"] in again[3]["content"]
    assert llm.last_call["provider"] == "gemini" and llm.last_call["rounds"] == 2


def test_agent_stops_after_three_rounds(shop, keys):
    look = called("find_customers", {"query": "ramesh"})
    sent = keys([look, look, look])
    os.environ["FALLBACK2_KEY"] = ""
    with pytest.MonkeyPatch.context() as m:
        m.setattr(llm, "chat_models", lambda: [("x", "m", "https://x/", "k")])
        assert ask("hello")["status"] == "unclear"
    assert len(sent) == 3
    assert json.loads(sent[2][0].data)["tool_choice"]["function"]["name"] == "propose"


def test_agent_cannot_invent(shop, keys):
    keys([proposed(entry("credit", ["c003"], 500)), proposed(entry("credit", ["c003"], 500)),
          proposed(entry("credit", ["c999"], 50)),
          proposed(entry("payment", [], 50, new_customer_name="Mahesh")),
          proposed(entry("credit", ["c006"], 270)), proposed(entry("payment", ["c007"], full_balance=True))])
    r = ask("Sunita took rice")
    assert (r["status"], r["text"], r["customer"]["id"]) == ("needs_amount", "How much did Sunita take?", "c003")
    assert ask("Someone took 50")["text"] == "Who is this for?"
    assert ask("Mahesh paid 50")["status"] == "say"
    assert ask("Aslam ne do sau saath ka chawal liya")["amount"] == 260
    assert ask("Geeta cleared it")["text"] == "Geeta owes nothing right now."


def test_agent_reply_must_match_the_card(shop, keys):
    for reply, fits in (("Got it, Sunita took 50. Save it?", True), ("Got it, Sunita took 60. Save it?", False),
                        ("Got it, Sunita paid 50. Save it?", False), ("Got it, Kamla took 50. Save it?", False),
                        ("Saved 50 for Sunita. Anything else?", False), ("सुनीता ने 50 लिए। सेव कर दूँ?", False)):
        keys([proposed(entry("credit", ["c003"], 50), reply=reply)])
        assert ("reply" in ask("Sunita took 50")) == fits, reply
    keys([proposed(entry("credit", ["c003"], 50), reply="सुनीता ने 50 का दूध लिया। सेव कर दूँ?")])
    r = ask("सुनीता ने पचास का दूध लिया", language="hindi")
    assert r["lang"] == "hi" and r["reply"].startswith("सुनीता")


def test_agent_paying_too_much_is_asked_about(shop, keys):
    keys([proposed(entry("payment", ["c012"], 100), reply="Got it, Deepak paid 100. Save it?")] * 2)
    r = ask("Deepak paid 100")
    assert r["overpaid"] and r["balance_after"] == -25 and "reply" not in r
    assert "overpaid" not in ask("Deepak paid 100 advance")


def test_agent_which_ramesh_paid_everything(shop, keys):
    keys([proposed(entry("payment", ["c001", "c002"], full_balance=True), reply="Which Ramesh, dairy or B-block?")])
    r = ask("Ramesh paid everything")
    assert r["status"] == "needs_choice" and r["amount"] is None
    assert [(c["amount"], c["balance_after"]) for c in r["candidates"]] == [(450, 0), (1200, 0)]


def test_agent_corrects_what_is_not_saved_yet(shop, keys):
    waiting = [{"said": "Deepak took sugar for 50", "did": "WAITING FOR YES: credit 50 (sugar) for Deepak [c012]"}]
    keys([proposed(entry("change_amount", ["c012"], 70))] * 2)
    r = ask("no, make it 70", history=waiting)
    assert (r["action"], r["amount"], r["note"], r["balance_after"]) == ("credit", 70, "sugar", 145)
    saved = [{"said": "x", "did": "SAVED: credit 50 (sugar) for Deepak [c012]"}]
    assert ask("make it 70", history=saved)["action"] == "change_amount"


def test_agent_someone_new_who_took_and_gave(shop, keys):
    keys([proposed(entry("new_customer", [], 100, new_customer_name="Kiran"),
                   entry("payment", [], 50, new_customer_name="Kiran"))])
    r = ask("Kiran took 100 and gave 50")
    assert (r["status"], r["amount"], r["more"][0]["amount"]) == ("needs_new_customer", 100, 50)


def test_agent_is_told_when_a_name_is_missing_and_a_busy_model_is_tried_again(shop, keys):
    sent = keys([http_error(503), http_error(503), http_error(503), proposed(entry("new_customer", [], 90)),
                 proposed(entry("new_customer", [], 90, new_customer_name="Farhan"))])
    assert ask("New customer Farhan took 90")["new_customer_name"] == "Farhan"
    assert len(sent) == 5 and "no new_customer_name" in json.loads(sent[4][0].data)["messages"][3]["content"]


def test_agent_reads_an_answer_that_groq_refused(shop, keys):
    body = json.dumps({"error": {"code": "tool_use_failed", "failed_generation": json.dumps(
        {"entries": [entry("cancel_last", ["c009"])], "reply_text": "", "reply_language": "en"})}})
    sent = keys([urllib.error.HTTPError("u", 400, "no", {}, io.BytesIO(body.encode()))])
    assert ask("cancel the last entry of Kamla")["action"] == "cancel_last" and len(sent) == 1


def test_agent_never_says_ids_or_asks_to_save_a_choice(shop, keys):
    for reply, fits in (("Ramesh (c002) aur Ramesh (c001) ne 100 liye?", False), ("Ramesh ne 100 liye. Save kar doon?", False),
                        ("Kaun se Ramesh, dairy wale ya B-block wale?", True)):
        keys([proposed(entry("credit", ["c001", "c002"], 100), reply=reply)])
        assert ("reply" in ask("Ramesh ne 100 rupees udhar liye")) == fits, reply


def test_agent_question(shop, keys):
    keys([proposed(reply="Yeh Sunita ke liye hai? Save kar doon?", is_question=True, english_text="Is this for Sunita?")])
    r = ask("haan wahi wala rakh do ji")
    assert (r["status"], r["text"], r["reply"], r["listen"]) == ("say", "Is this for Sunita?", "Yeh Sunita ke liye hai?", True)


def test_agent_asks_only_for_the_amount(shop, keys):
    keys([proposed(entry("payment", ["c006"]), reply="What was the amount for the transaction?", is_question=True),
          proposed(reply="Kitne ka chawal tha?", is_question=True, english_text="How much was the rice?"),
          proposed(entry("credit", ["c001", "c002"], note="milk"))])
    r = ask("Aslam ne paise diye")
    assert (r["status"], r["action"], r["reply"]) == ("needs_amount", "payment", "Aslam ne kitne diye?")
    r = ask("Sunita ne chawal liya hai")
    assert (r["status"], r["action"], r["customer"]["id"]) == ("needs_amount", "credit", "c003")
    r = ask("Ramesh took milk")
    assert r["status"] == "needs_choice" and r["amount"] is None and len(r["candidates"]) == 2


def test_agent_looks_again_when_something_is_off(shop, keys):
    # Asked for an amount that was said, the wrong person, the wrong way round, a made-up amount.
    for said, first in (
        ("Sunita took 50", proposed(reply="How much did she take?", is_question=True)),
        ("Sunita took 50", proposed(entry("credit", ["c009"], 50))),
        ("Sunita took 50", proposed(entry("payment", ["c003"], 50))),
        ("Sunita took 50 and 20", proposed(entry("credit", ["c003"], 90))),
    ):
        sent = keys([first, proposed(entry("credit", ["c003"], 50))])
        before = len(sent)
        r = ask(said)
        assert (r["status"], r["action"], r["customer"]["id"], r["amount"]) == ("ready", "credit", "c003", 50), said
        assert len(sent) - before == 2
        assert "error" in json.loads(sent[-1][0].data)["messages"][3]["content"]


def test_agent_asks_when_it_stays_unsure(shop, keys):
    keys([proposed(entry("payment", ["c003"], 50))] * 2)
    assert ask("Sunita took 50")["text"] == "Did Sunita take 50, or give 50?"
    keys([proposed(entry("credit", ["c009"], 50))] * 2)
    assert ask("Sunita took 50")["customer"]["id"] == "c003"  # the name that was said wins


def test_which_way_the_money_went():
    for said, way in (("Sunita took 50", "credit"), ("Aslam ne 50 diye", "payment"), ("Maine Ramesh ko 50 diye", None),
                      ("Kiran took 100 and gave 50", None), ("Imran se 200 mil gaye", "payment"), ("Mohan ka 150 likh de", None),
                      ("सुनीता ने डेढ़ सौ की चीनी ली", "credit"), ("Ramesh se 200 liye", None)):
        assert voice.guard.direction(said) == way, said


def test_agent_knows_the_current_customer(shop, keys):
    sent = keys([proposed(entry("payment", ["c006"], 20)), proposed(entry("cancel_last", ["c009"], entry_id="1"))])
    assert ask("usne 20 diye", focus="c006")["customer"]["id"] == "c006"
    said = json.loads(sent[0][0].data)["messages"][1]["content"]
    assert "CURRENT CUSTOMER, unless another is named: Aslam [c006]: Aslam [c006], rickshaw wala" in said
    assert "last payment" in said and "1. " in said
    assert ask("Kamla ki last entry hata do", focus="c006")["target_entry"]["entry_id"] == db.latest_entry("c009")["entry_id"]
    keys([proposed()])
    assert ask("x", focus="someone-else")["status"] == "unclear"


def test_whisper_is_told_what_to_expect(keys):
    sent = keys([{"text": "10", "language": "english"}, {"text": "haan", "language": "hindi"}])
    assert stt.transcribe(CLIP, "webm", CUSTOMERS, "", "amount")["transcript"] == "10"
    assert b"pachaas" in sent[0][0].data and b"Surf Excel" not in sent[0][0].data
    assert b"whisper-large-v3-turbo" in sent[0][0].data and b'name="language"' in sent[0][0].data
    stt.transcribe(CLIP, "webm", CUSTOMERS, "Ramesh, dairy wala", "customer_choice")
    assert b"Ramesh, dairy wala" in sent[1][0].data


def test_choosing_by_balance_and_never_by_default(keys):
    two = [{"id": "c001", "name": "Ramesh", "description": "dairy wala", "balance": 550},
           {"id": "c002", "name": "Ramesh", "description": "bhaiya, B-block", "balance": 1200}]
    sent = keys([])
    assert voice.choose("the one who has 1200 rupees debt", two) == "c002"
    assert voice.choose("zyada wala", two) == "c002" and voice.choose("kam wala", two) == "c001"
    for nothing in ("the one", "Ramesh", "wo wala", "the one who has 300"):
        assert voice.choose(nothing, two) is None
    assert not sent


def test_an_older_entry_can_be_cancelled(shop):
    first = db.save_entry({"action": "credit", "customer_id": "c003", "amount": 70})
    db.save_entry({"action": "credit", "customer_id": "c003", "amount": 10})
    assert db.save_entry({"action": "cancel_last", "customer_id": "c003", "entry_id": first["entry_id"]})["balance"] == 310
    assert same_as_entries("c003") == 310
    with pytest.raises(ValueError):
        db.save_entry({"action": "cancel_last", "customer_id": "c003", "entry_id": first["entry_id"]})


# ---------------------------------------------------------------- the voice

@pytest.fixture
def polly(monkeypatch):
    """Records every call to Polly. `refuse` holds (engine, lang) pairs that it says no to."""
    from botocore.exceptions import ClientError
    spec = importlib.util.spec_from_file_location("data_lambda", os.path.join(HERE, "..", "data", "lambda_function.py"))
    data = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(data)
    calls, refuse = [], set()

    class Polly:
        def __init__(self, region):
            self.region = region

        def synthesize_speech(self, **kw):
            calls.append((self.region, kw["Engine"], kw["LanguageCode"]))
            assert (kw["TextType"] == "ssml") == (kw["Engine"] == "neural")
            if (kw["Engine"], kw["LanguageCode"]) in refuse:
                raise ClientError({"Error": {"Code": "ValidationException", "Message": "no"}}, "SynthesizeSpeech")
            return {"AudioStream": io.BytesIO(b"mp3")}

    monkeypatch.setattr(data, "get_polly", Polly)
    return data, calls, refuse


def test_hindi_is_neural_and_english_is_generative_first(polly):
    data, calls, refuse = polly
    refuse.add(("generative", "en-IN"))
    data.speak("नमस्ते", "hi-IN")
    data.speak("Hello", "en-IN")
    data.speak("Hello again", "en-IN")
    assert calls == [
        ("ap-south-1", "neural", "hi-IN"),
        ("eu-central-1", "generative", "en-IN"), ("ap-south-1", "neural", "en-IN"),
        ("ap-south-1", "neural", "en-IN"),  # not asked again for a while
    ]
    with pytest.raises(ValueError):
        data.speak("Hello", "fr-FR")


def test_a_noise_is_never_a_yes(keys):
    def heard(text, logprob=-0.3):
        keys([{"text": text, "segments": [{"text": text, "avg_logprob": logprob, "no_speech_prob": 0}]}])
        return stt.transcribe(CLIP, "webm", CUSTOMERS, "", "yes_no")["transcript"]

    assert heard(" Haan.") == "Haan."
    assert heard(" Haan ji, save kar do.") == "Haan ji, save kar do."
    assert heard(" Haan, nahi.") == ""
    assert heard(" Haan.", -1.2) == ""


def test_agent_cannot_claim_it_cancelled(shop, keys):
    claim = proposed(reply="Got it, cancelled Kamla's last entry.", english_text="Got it, cancelled Kamla's last entry.")
    keys([claim, proposed(entry("cancel_last", ["c009"]))])
    assert ask("cancel what I just said for Kamla")["action"] == "cancel_last"
    keys([claim, claim])
    assert ask("cancel what I just said for Kamla")["status"] == "unclear"


def test_cancel_what_i_just_said_needs_no_ai(shop, keys):
    sent = keys([])

    def after(did, said):
        return ask(said, history=[{"said": "x", "did": did}])

    for said in ("cancel what I just said", "jo abhi bola woh hata do", "cancel what I just said for Kamla", "cancel karo"):
        r = after("SAVED: credit 60 (dal) for Kamla [c009]", said)
        assert (r["status"], r["action"], r["customer"]["id"]) == ("ready", "cancel_last", "c009"), said
        assert r["target_entry"]["entry_id"] == db.latest_entry("c009")["entry_id"]
    r = after("NOT SAVED, the shopkeeper said no: credit 30 for Kamla [c009]", "cancel what I just said")
    assert r["status"] == "say" and "wasn't saved" in r["text"] and not r["listen"]
    assert not sent
    # About another customer, or an older entry, or a change: those go to the assistant.
    for said in ("cancel the last entry of Sunita", "Kamla ka 60 cancel karo", "Kamla took 50"):
        assert voice.guard.undo(said, CUSTOMERS, [{"said": "x", "did": "SAVED: credit 60 for Kamla [c009]"}], "en") is None, said
