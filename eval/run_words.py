"""
One-word answers through Whisper. The clips are made with the Indian English voices of Windows, not recorded.

  GROQ_API_KEY=... python eval/run_words.py [whisper model]

Uses one request per clip (15). Groq allows 10 a minute and 100 a day for free, so this waits between clips.
"""

import base64
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "..", "backend"), os.path.join(HERE, "..", "backend", "voice")]

import stt  # noqa: E402

if len(sys.argv) > 1:
    stt.ANSWER_MODEL = sys.argv[1]
folder = os.path.join(HERE, "audio_words")
with open(os.path.join(folder, "clips.jsonl"), encoding="utf-8") as f:
    clips = [json.loads(line) for line in f]

for i, clip in enumerate(clips):
    if i:
        time.sleep(float(os.environ.get("EVAL_DELAY", 6.5)))
    with open(os.path.join(folder, clip["file"]), "rb") as f:
        audio = base64.b64encode(f.read()).decode()
    started = time.time()
    try:
        heard = stt.transcribe(audio, "wav", [], "", clip["expect"])["transcript"]
    except stt.Unavailable as e:
        heard = f"(not available: {e})"
    print(f'{clip["said"] or "(noise)":8} -> {heard!r:20} {time.time() - started:.2f} s', flush=True)
