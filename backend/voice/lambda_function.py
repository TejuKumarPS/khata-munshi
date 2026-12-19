import json
import os
import time
import uuid

import boto3
from botocore.config import Config
from shared import db, http, llm, numbers
import agent
import decide as D
import guard
import stt

REGION = "ap-south-1"
BUCKET = os.environ.get("BUCKET") or os.environ["S3_BUCKET"]
LANGUAGE_MODE = os.environ.get("LANGUAGE_MODE", "multi")  # or one language, such as "en-IN"
s3 = boto3.client("s3", region_name=REGION, config=Config(signature_version="s3v4"))
transcribe = boto3.client("transcribe", region_name=REGION)
EXTS = {"webm", "mp4", "m4a", "wav", "mp3", "ogg"}
YES = {
    "haan", "han", "ha", "haa", "ji", "haanji", "theek", "thik", "sahi",
    "yes", "ok", "okay", "bilkul", "हाँ", "हां", "जी", "ठीक", "सही",
} | {"correct", "right", "sure", "yeah", "yep", "confirm", "confirmed", "save", "yup"}
NO = {
    "nahi", "nahin", "na", "galat", "ruko", "cancel", "no",
    "नहीं", "ना", "गलत", "रुको",
} | {"wrong", "stop", "nope", "incorrect", "don't", "dont", "mat", "मत"}


def start_job(key):
    job = "khata-" + uuid.uuid4().hex[:12]
    args = dict(
        TranscriptionJobName=job,
        Media={"MediaFileUri": f"s3://{BUCKET}/{key}"},
        MediaFormat=key.rsplit(".", 1)[-1],
        OutputBucketName=BUCKET,
        OutputKey=f"transcripts/{job}.json",
    )
    if LANGUAGE_MODE == "multi":
        args["IdentifyMultipleLanguages"] = True
        args["LanguageOptions"] = ["en-IN", "hi-IN"]
    else:
        args["LanguageCode"] = LANGUAGE_MODE
    transcribe.start_transcription_job(**args)
    return job


def check_job(job):
    r = transcribe.get_transcription_job(TranscriptionJobName=job)["TranscriptionJob"]
    status = r["TranscriptionJobStatus"]
    if status == "COMPLETED":
        obj = s3.get_object(Bucket=BUCKET, Key=f"transcripts/{job}.json")
        data = json.loads(obj["Body"].read())
        return {
            "status": "COMPLETED",
            "transcript": data["results"]["transcripts"][0]["transcript"],
        }
    if status == "FAILED":
        return {"status": "FAILED"}
    return {"status": "IN_PROGRESS"}


def yesno(text):
    words = {w.strip(".,!?।") for w in text.lower().split()}
    y, n = words & YES, words & NO
    if n and not y:
        return {"status": "no"}
    if y and not n:
        return {"status": "yes"}
    try:
        system = (
            'Reply ONLY with JSON {"answer": "yes" or "no" or "unclear"}. '
            "The shopkeeper was asked to confirm a ledger entry. "
            "Classify their Hinglish or English reply."
        )
        a = llm._json(llm._converse(system, text, 50, as_json=True, fast=True)).get("answer")
        return {"status": a if a in ("yes", "no") else "unclear"}
    except Exception as e:
        print("yesno error", repr(e))
        return {"status": "unclear"}


CUSTOMERS_TTL_S = 60
_kept = {}  # shop_id -> (time read, customers)


def shop_customers(ids=None):
    """
    The shop's customers, read from DynamoDB at most once a minute.
    ids: the customers the app already knows. If they differ from ours, someone was added, so read again.
    """
    at, rows = _kept.get(db.sid(), (0.0, []))
    fresh = time.time() - at < CUSTOMERS_TTL_S
    if fresh and (ids is None or set(ids) == {c["customer_id"] for c in rows}):
        return rows
    rows = db.list_customers()
    _kept[db.sid()] = (time.time(), rows)
    return rows


def log(step, started, **more):
    """One JSON line per request. No names, amounts or sentences."""
    print(json.dumps({"at": step, "total_ms": round((time.time() - started) * 1000), **more}))


def whisper(data):
    started = time.time()
    ext = data.get("ext", "webm")
    if ext not in EXTS:
        raise ValueError("unsupported ext")
    try:
        r = stt.transcribe(data.get("audio") or "", ext, shop_customers(), str(data.get("hint") or ""),
                           str(data.get("expect") or ""))
    except stt.Unavailable as e:
        log("whisper", started, ok=False, why=str(e)[:120])
        return None
    ms = round((time.time() - started) * 1000)
    log("whisper", started, ok=True, model=stt.model_for(data.get("expect")), expect=data.get("expect") or "entry", language=r["language"], empty=not r["transcript"])
    return {**r, "ms": ms}


def interpret(data):
    transcript = (data.get("transcript") or "").strip()
    mode = data.get("mode", "entry")
    if mode == "yesno":
        return yesno(transcript)
    if mode == "choose":
        cid = choose(transcript, data.get("candidates") or [])
        return {"status": "chosen", "customer_id": cid} if cid else {"status": "unclear"}
    if not transcript:
        return {"status": "unclear", "readback_text": D.T_UNCLEAR, "transcript": ""}
    if isinstance(data.get("customers"), list):
        return ask_agent(data, transcript)
    return one_shot(transcript, data.get("customer_ids"))


def one_shot(transcript, ids=None):
    """The older way: one answer from one model, without tools. Also the way for Bedrock."""
    # Without the app's list there is no way to tell if the kept one is out of date.
    customers = shop_customers(ids) if isinstance(ids, list) else db.list_customers()
    out = llm.interpret_entry(transcript, customers)
    return D.decide(out, customers, transcript, db.latest_entry, db.balance)


GENERIC = numbers.words("""the one who has that this which wala wali wale waala ka ke ki ko se ne hai hain is of in with from and
  it him her to a an please ji haan yes woh wo jo jiska jiske वाला वाली वाले का के की को से ने है हैं वो वह जो जिसका जी""")
MORE = {"more", "most", "higher", "highest", "bigger", "zyada", "jyada", "bada", "ज्यादा", "बड़ा"}
LESS = {"less", "least", "lower", "lowest", "smaller", "kam", "chhota", "कम", "छोटा"}


def choose(transcript, candidates):
    """Which of the candidates was meant. None asks again: a generic "the one" is never an answer."""
    w = numbers.words(transcript)
    candidates = [c for c in candidates if isinstance(c, dict) and isinstance(c.get("id"), str)]
    balances = {c["id"]: c["balance"] for c in candidates if isinstance(c.get("balance"), int)}
    names = {x for c in candidates for x in numbers.words(str(c.get("name", "")))}
    if not [x for x in w if x not in GENERIC and x not in names]:
        return None
    said = [n for n in numbers.said(transcript) if n > 9]
    if said and balances:
        match = [cid for cid, bal in balances.items() if bal in said]
        return match[0] if len(match) == 1 else None
    if len(balances) == len(candidates) > 1 and len(set(balances.values())) == len(balances):
        for wanted, pick in ((MORE, max), (LESS, min)):
            if {numbers.fold(x) for x in wanted} & set(w):
                return pick(balances, key=balances.get)
    return llm.choose_customer(transcript, candidates)


def shop_for_agent(sent):
    """
    Our own customers, with the balances the app shows. Those are only for the model to read: every
    amount that is shown or saved is worked out from the database.
    """
    sent = {c["id"]: c for c in sent if isinstance(c, dict) and isinstance(c.get("id"), str)}
    rows = []
    for c in shop_customers(list(sent)):
        balance = sent.get(c["customer_id"], {}).get("balance")
        rows.append({**c, "balance": balance if type(balance) is int else None})
    return rows


def read_history(turns):
    rows = []
    for t in turns if isinstance(turns, list) else []:
        if isinstance(t, dict):
            said, did = (str(t.get(k) or "").replace("\n", " ")[:300] for k in ("said", "did"))
            rows.append({"said": said, "did": did})
    return rows[-4:]


def profile(c, entries, balance):
    """All the assistant needs to know about one customer. The entries are numbered, newest first."""
    live = [e for e in entries if not e.get("voided")]
    paid = next((db.ist_day(e["ts"]) for e in live if e["type"] == "payment"), "never")
    rows = [f'{i}. {db.ist_day(e["ts"])} {e["type"]} {int(e["amount"])} {e.get("note", "")}'.strip()
            for i, e in enumerate(live[:10], 1)]
    return (f'{c["name"]} [{c["customer_id"]}], {c.get("description") or "no description"}, '
            f'{"has a phone number" if c.get("phone") else "no phone number"}, balance {balance}, last payment {paid}. '
            f'Newest entries: {"; ".join(rows) or "none"}')


def ask_agent(data, transcript):
    lang = data.get("lang")
    if lang not in guard.LANGS:
        lang = numbers.language(transcript, str(data.get("language") or ""))
    customers = shop_for_agent(data["customers"])
    history = read_history(data.get("history"))
    known = {c["customer_id"]: c for c in customers}
    entries, balances = {}, {}

    def entries_of(cid):
        if cid not in entries:
            entries[cid] = db.entries_for(cid)
        return entries[cid]

    def balance_of(cid):
        if cid not in balances:
            balances[cid] = db.balance(cid)
        return balances[cid]

    def get_last_entries(args):
        cid = args.get("customer_id")
        if cid not in known:
            return {"error": "no such customer"}
        n = max(1, min(10, D._int(args.get("n")) or 5))
        return [
            {"entry_id": e["entry_id"], "type": e["type"], "amount": int(e["amount"]), "note": e.get("note", ""),
             "date": db.ist_day(e["ts"])}
            for e in entries_of(cid) if not e.get("voided")
        ][:n]

    def find_customers(args):
        wanted = numbers.words(str(args.get("query") or ""))
        rows = []
        for c in customers:
            text = numbers.words(" ".join(str(c.get(k) or "") for k in ("name", "name_hi", "description")))
            hits = sum(any(t.startswith(x) or x.startswith(t) for t in text) for x in wanted)
            if hits:
                rows.append((hits, c))
        rows.sort(key=lambda r: -r[0])
        found = []
        for _, c in rows[:8]:
            last = next((e for e in entries_of(c["customer_id"]) if not e.get("voided")), None)
            found.append({"id": c["customer_id"], "name": c["name"], "description": c.get("description", ""),
                          "balance": balance_of(c["customer_id"]), "last_entry": db.ist_day(last["ts"]) if last else None})
        return found

    undo = guard.undo(transcript, customers, history, lang)
    if undo:
        return undo if undo.get("status") else (
            guard.check(undo, customers, transcript, lang, history, balance_of, entries_of)
            or {"status": "unclear", "readback_text": D.T_UNCLEAR, "transcript": transcript, "lang": lang})

    focus = known.get(data.get("focus"))
    said = guard.named(transcript, customers)
    said = said if len(said) <= 2 else []
    people = [profile(c, entries_of(c["customer_id"]), balance_of(c["customer_id"])) for c in said]
    if focus:
        whole = "" if focus in said else ": " + profile(focus, entries_of(focus["customer_id"]), balance_of(focus["customer_id"]))
        people.append(f'CURRENT CUSTOMER, unless another is named: {focus["name"]} [{focus["customer_id"]}]{whole}')
    proposal = agent.run(
        transcript, lang, customers, history,
        {"find_customers": find_customers, "get_last_entries": get_last_entries},
        "\n".join(people), lambda p: guard.problem(p, customers, transcript, history),
    )
    result = guard.check(proposal, customers, transcript, lang, history, balance_of, entries_of) if proposal else None
    if not result and not proposal and llm.MODEL_ID:
        result = {**one_shot(transcript, list(known)), "lang": lang}
    return result or {"status": "unclear", "readback_text": D.T_UNCLEAR, "transcript": transcript, "lang": lang}


def lambda_handler(event, context):
    if http.is_options(event):
        return http.resp({}, 200)
    if not http.authorized(event):
        return http.err("unauthorized", 401)
    try:
        method, path, q, body = http.parse(event)
        if path == "/voice/health":
            return http.resp({"service": "khata-voice"})
        if method == "POST" and path == "/voice/upload-url":
            ext = body.get("ext", "webm")
            if ext not in EXTS:
                return http.err("unsupported ext")
            key = f"audio/{uuid.uuid4().hex}.{ext}"
            url = s3.generate_presigned_url(
                "put_object", Params={"Bucket": BUCKET, "Key": key}, ExpiresIn=600
            )
            return http.resp({"upload_url": url, "s3_key": key})
        if method == "POST" and path == "/voice/transcribe":
            key = body.get("s3_key", "")
            if not key.startswith("audio/"):
                return http.err("bad s3_key")
            return http.resp({"job_name": start_job(key)})
        if method == "GET" and path == "/voice/transcribe":
            job = q.get("job", "")
            if not job.startswith("khata-"):
                return http.err("bad job")
            return http.resp(check_job(job))
        if method == "POST" and path == "/voice/interpret":
            started = time.time()
            llm.last_call.clear()
            result = interpret(body)
            log("interpret", started, mode=body.get("mode", "entry"), status=result["status"], **llm.last_call)
            return http.resp(result)
        if method == "POST" and path == "/voice/whisper":
            result = whisper(body)
            # 503 tells the app to use Amazon Transcribe for this clip.
            return http.resp(result) if result else http.err("whisper unavailable", 503)
    except ValueError as exc:
        return http.err(str(exc), 400)
    except Exception as e:
        print("ERROR", repr(e))
        return http.err("server error", 500)
    return http.err("not found", 404)
