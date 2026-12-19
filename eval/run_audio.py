import json
import os
import time
import urllib.request

try:
    from dotenv import load_dotenv
    load_dotenv(override=True)
except ImportError:
    pass

from run_eval import HERE, ids_of, passed, run

BASE = os.environ["API_BASE"]
KEY = os.environ.get("DEMO_KEY", "")
TOKEN = os.environ.get("ID_TOKEN", "")  # after cutover: Cognito ID token
HEADERS = {"content-type": "application/json"}
if TOKEN:
    HEADERS["authorization"] = "Bearer " + TOKEN
elif KEY:
    HEADERS["x-demo-key"] = KEY

rows = [
    json.loads(l)
    for l in open(os.path.join(HERE, "test.jsonl"), encoding="utf-8")
    if l.strip()
]


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, method=method, data=data, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def transcribe(path):
    up = call("POST", "/voice/upload-url", {"ext": path.rsplit(".", 1)[-1]})
    with open(path, "rb") as f:
        urllib.request.urlopen(
            urllib.request.Request(up["upload_url"], data=f.read(), method="PUT"),
            timeout=60,
        ).read()
    job = call("POST", "/voice/transcribe", {"s3_key": up["s3_key"]})["job_name"]
    for _ in range(60):
        r = call("GET", "/voice/transcribe?job=" + job)
        if r["status"] != "IN_PROGRESS":
            return r.get("transcript", "")
        time.sleep(1.5)
    return ""


def line_of(name):
    who, n = os.path.splitext(name)[0].split("_")
    return int(n) if who in ("A", "B") else 15 + int(n)


clips = sorted(
    f
    for f in os.listdir(os.path.join(HERE, "audio"))
    if f.endswith((".m4a", ".mp3", ".wav", ".webm", ".mp4", ".ogg"))
)
ok = 0
for f in clips:
    row = rows[line_of(f) - 1]
    heard = transcribe(os.path.join(HERE, "audio", f))
    good = passed(row["expect"], run(heard))
    ok += good
    print("PASS" if good else "FAIL", f, "| said:", row["utterance"], "| heard:", heard)
print(f"End to end: {ok} of {len(clips)}")
