import json
import os
import uuid

import boto3
from botocore.config import Config
from shared import db, http, llm
import decide as D

REGION = "ap-south-1"
BUCKET = os.environ.get("BUCKET") or os.environ["S3_BUCKET"]
LANGUAGE_MODE = os.environ.get("LANGUAGE_MODE", "multi")  # or one language, such as "en-IN"
s3 = boto3.client("s3", region_name=REGION, config=Config(signature_version="s3v4"))
transcribe = boto3.client("transcribe", region_name=REGION)
EXTS = {"webm", "mp4", "m4a", "wav", "mp3", "ogg"}
YES = {
    "haan", "han", "ha", "haa", "ji", "haanji", "theek", "thik", "sahi",
    "yes", "ok", "okay", "bilkul", "हाँ", "हां", "जी", "ठीक", "सही",
} | {"correct", "right", "sure", "yeah", "yep", "confirm", "confirmed"}
NO = {
    "nahi", "nahin", "na", "galat", "ruko", "cancel", "no",
    "नहीं", "ना", "गलत", "रुको",
} | {"wrong", "stop", "nope", "incorrect"}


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
        a = llm._json(llm._converse(system, text, 50)).get("answer")
        return {"status": a if a in ("yes", "no") else "unclear"}
    except Exception as e:
        print("yesno error", repr(e))
        return {"status": "unclear"}


def interpret(data):
    transcript = (data.get("transcript") or "").strip()
    mode = data.get("mode", "entry")
    if mode == "yesno":
        return yesno(transcript)
    if mode == "choose":
        cid = llm.choose_customer(transcript, data.get("candidates") or [])
        return {"status": "chosen", "customer_id": cid} if cid else {"status": "unclear"}
    if not transcript:
        return {"status": "unclear", "readback_text": D.T_UNCLEAR, "transcript": ""}
    customers = db.list_customers()
    out = llm.interpret_entry(transcript, customers)
    return D.decide(out, customers, transcript, db.latest_entry, db.balance)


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
            return http.resp(interpret(body))
    except ValueError as exc:
        return http.err(str(exc), 400)
    except Exception as e:
        print("ERROR", repr(e))
        return http.err("server error", 500)
    return http.err("not found", 404)
