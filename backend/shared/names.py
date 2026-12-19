"""Writes Hindi-letter names in English letters: किरण -> Kiran."""

import re
import unicodedata

_CONSONANTS = dict(zip(
    "क ख ग घ ङ च छ ज झ ञ ट ठ ड ढ ण त थ द ध न प फ ब भ म य र ल व श ष स ह ळ".split(),
    "k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h l".split(),
))
_VOWELS = dict(zip("अ आ इ ई उ ऊ ऋ ए ऐ ओ औ ऑ".split(), "a a i i u u ri e ai o au o".split()))
_SIGNS = dict(zip("ा ि ी ु ू ृ े ै ो ौ ॉ".split(), "a i i u u ri e ai o au o".split()))
_HINDI = re.compile(r"[\u0900-\u097f]+")


def has_hindi(text: str) -> bool:
    return bool(_HINDI.search(text or ""))


def _word(word: str) -> str:
    word = unicodedata.normalize("NFD", word).replace("\u093c", "").replace("ज्ञ", "ग्य")
    parts = []  # [consonant, vowel, True if the vowel was not written]
    for ch in word:
        if ch in _CONSONANTS:
            parts.append([_CONSONANTS[ch], "a", True])
        elif ch in _VOWELS:
            parts.append(["", _VOWELS[ch], False])
        elif ch in _SIGNS and parts:
            parts[-1][1:] = [_SIGNS[ch], False]
        elif ch == "\u094d" and parts:
            parts[-1][1:] = ["", False]
        elif ch in "\u0901\u0902" and parts:
            parts[-1][1] += "n"
            parts[-1][2] = False
    # Hindi drops the unwritten "a" at the end of a word, and between two fuller sounds.
    if len(parts) > 1 and parts[-1][2] and parts[-2][1]:
        parts[-1][1] = ""
    for i in range(len(parts) - 2, 0, -1):
        if parts[i][2] and parts[i - 1][1] and parts[i + 1][1]:
            parts[i][1] = ""
    return "".join(c + v for c, v, _ in parts)


def latin(text: str) -> str:
    """English letters only. Text without Hindi letters comes back as it was."""
    if not has_hindi(text):
        return text
    out = _HINDI.sub(lambda m: _word(m[0]), text)
    return re.sub(r"\b[a-z]", lambda m: m[0].upper(), out)
