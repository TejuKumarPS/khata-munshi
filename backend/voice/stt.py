"""Speech to text with Whisper on Groq's free tier."""

import base64
import json
import os
import re
import time
import urllib.error
import urllib.request
import uuid

from shared import llm

URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MODEL = os.environ.get("WHISPER_MODEL", "whisper-large-v3")
GOODS = (
    "udhaar, baaki, wapas, jama, hisaab, dal, atta, chawal, cheeni, chai patti, doodh, biscuit, tel, sabun, "
    "Lays, Kurkure, Parle-G, Maggi, Amul, Surf Excel"
)
MAX_BYTES = 4_000_000
MIN_BYTES = 1_200
# Anything outside English and Hindi letters: Whisper sometimes writes spoken Hindi in Urdu letters.
OTHER_SCRIPT = re.compile(r"[^\W\d_a-zA-Z\u00c0-\u024f\u0900-\u097f]")

_busy_until = 0.0


class Unavailable(Exception):
    """Whisper cannot be used right now, so the app should use Amazon Transcribe."""


def hint(customers):
    """Whisper copies the spelling and the language it is shown here. It reads only the last 224 tokens.

    Without a Hinglish line it sometimes translates Hindi into English and loses what happened."""
    names = list(dict.fromkeys(c["name"] for c in customers))[:40]
    return f"{GOODS}. {', '.join(names)}. Bittu ne teen sau ka rashan liya, baaki kal dega. Bittu paid back 20 rupees."


def _send(audio, ext, prompt, language, timeout):
    edge = uuid.uuid4().hex
    fields = {"model": MODEL, "response_format": "verbose_json", "temperature": "0", "prompt": prompt}
    if language:
        fields["language"] = language
    parts = [
        f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items()
    ]
    parts.append(
        f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="clip.{ext}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n".encode() + audio + f"\r\n--{edge}--\r\n".encode()
    )
    req = urllib.request.Request(URL, data=b"".join(parts), method="POST", headers={
        "authorization": f"Bearer {llm.groq_key()}",
        "content-type": f"multipart/form-data; boundary={edge}",
        "user-agent": "khata-munshi/1.0",
    })
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


def _plain(text):
    # Vowel signs are not word characters in a regex, so only known punctuation is taken out.
    return re.sub(r"[\s.,;:!?'\"()\-।…]+", " ", text.lower()).strip()


def clean(data, prompt):
    """The words that were said, or "" for a silence that Whisper filled with words of its own."""
    segments = data.get("segments")
    if segments:
        said = [
            s["text"] for s in segments
            if not (s.get("no_speech_prob", 0) > 0.6 and s.get("avg_logprob", 0) < -0.7)
            and s.get("compression_ratio", 1) < 2.6
        ]
        text = " ".join(t.strip() for t in said)
    else:
        text = (data.get("text") or "").strip()
    words = _plain(text)
    # A silent clip often comes back as a piece of the prompt, or as the end of a YouTube video.
    echo = len(words.split()) >= 4 and words in _plain(prompt)
    if not words or echo or re.fullmatch(r"(thank you( for watching)?|thanks for watching|you|bye)", words):
        return ""
    return text


def transcribe(audio_b64, ext, customers, answers=""):
    """answers: the words to expect when the shopkeeper is answering a question."""
    global _busy_until
    if not llm.groq_key():
        raise Unavailable("no Groq key")
    if time.time() < _busy_until:
        raise Unavailable("rate limited")
    if len(audio_b64) * 3 // 4 > MAX_BYTES:
        raise ValueError("clip too long")
    audio = base64.b64decode(audio_b64, validate=True)
    if len(audio) < MIN_BYTES:
        return {"transcript": "", "language": ""}
    prompt = answers[:300] or hint(customers)
    # "Ramesh, B-block" is a real answer, even though it is also in the prompt.
    echoed = "" if answers else prompt
    try:
        data = _send(audio, ext, prompt, None, 8)
        text = clean(data, echoed)
        if OTHER_SCRIPT.search(text):
            data = _send(audio, ext, prompt, "hi", 6)
            text = clean(data, echoed)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            _busy_until = time.time() + llm.retry_after(e, 30)
        raise Unavailable(f"HTTP {e.code}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Unavailable(repr(e)) from e
    return {"transcript": text, "language": str(data.get("language") or "").lower()}
