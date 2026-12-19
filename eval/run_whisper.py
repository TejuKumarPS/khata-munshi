"""The audio clips through Whisper and the AI, the way the app does it. Needs FALLBACK1_KEY in .env.

python eval/run_whisper.py                        the 15 recorded clips
python eval/run_whisper.py eval/audio_synthetic   10 clips made with Amazon Polly, not real voices

Groq's free tier allows 100 requests a day, and each clip uses two. WHISPER_MODEL picks the model.
"""

import base64
import os
import statistics
import sys
import time

from run_eval import HERE, customers, ids_of, llm, load, passed, run
import stt

folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "audio")
delay = float(os.environ.get("EVAL_DELAY", "7"))
own = os.path.join(folder, "clips.jsonl")
rows = load(own if os.path.exists(own) else os.path.join(HERE, "test.jsonl"))


def line_of(name):
    who, n = os.path.splitext(name)[0].split("_")
    return 15 + int(n) if who == "C" else int(n)


clips = sorted(f for f in os.listdir(folder) if f.endswith((".m4a", ".mp3", ".wav", ".webm", ".mp4", ".ogg")))
ok, listening, total, busy = 0, [], [], 0
for i, name in enumerate(clips):
    if i:
        time.sleep(delay)
    row = rows[line_of(name) - 1]
    with open(os.path.join(folder, name), "rb") as f:
        audio = base64.b64encode(f.read()).decode()
    started = time.perf_counter()
    try:
        heard = stt.transcribe(audio, name.rsplit(".", 1)[-1], customers)
    except stt.Unavailable as e:
        busy += 1
        print("SKIP", name, "| Whisper unavailable:", e)
        continue
    listening.append(time.perf_counter() - started)
    r = run(heard["transcript"], language=heard["language"])
    total.append(time.perf_counter() - started)
    good = passed(row["expect"], r)
    ok += good
    print(
        "PASS" if good else "FAIL", name, f"| {listening[-1]:.1f} s heard, {total[-1]:.1f} s understood",
        f"| {heard['language'] or '?'} | {llm.last_call.get('model')}", "| said:", row["utterance"],
        "| heard:", heard["transcript"], "" if good else f"| got: {r['status']} {r.get('action')} {ids_of(r)} {r.get('amount')}",
    )
print(f"{stt.MODEL}: {ok} of {len(clips) - busy} right, {busy} skipped")
if total:
    print(f"Whisper seconds: median {statistics.median(listening):.1f}, worst {max(listening):.1f}")
    print(f"With the AI: median {statistics.median(total):.1f}, worst {max(total):.1f}")
