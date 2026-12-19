"""
Reads the numbers in a spoken sentence, in English, Hinglish and Hindi. The same rules as
frontend/src/lib/read.ts. The AI's amounts are checked against these.
"""

import re
import unicodedata

from shared.names import has_hindi


def fold(text):
    text = unicodedata.normalize("NFD", text.lower())
    return re.sub("[\u093c\u0300-\u036f]", "", text).replace("\u0901", "\u0902")


def words(text):
    text = fold(text)
    text = re.sub("[०-९]", lambda m: str(ord(m[0]) - 0x0966), text)
    text = re.sub(r"(\d),(?=\d)", r"\1", text)
    text = re.sub(r"(\d)k\b", r"\g<1>000", text)
    text = re.sub(r"(\d)\.0+(?!\d)", r"\1", text)
    text = re.sub(r"(\d)\.(?=\d)", r"\1_", text)
    text = text.replace("₹", " rs ")
    text = re.sub(r"[^a-z0-9_\u00c0-\u024f\u0900-\u0963\u0966-\u097f]+", " ", text)
    return re.sub(r"(\d)(?=[^\d\s_])", r"\1 ", text).split()


def _set(text):
    return set(fold(text).split())


_COUNTS = [
    (1, 1, """ek do teen char/chaar paanch/panch chhe/che/chhah saat aath nau das
  gyarah/gyaarah barah/baarah terah chaudah pandrah solah satrah atharah/attharah unnis bees/bis
  ikkis/ikkees bais/baais teis/teyis chaubis/chaubees pachees/pachis/pachchees chhabbis sattais atthais untees tees/tis
  ikattis battis taintis chauntis paintis chhattis saintis adtis untalis chalis/chaalis/chalees
  iktalis bayalis taintalis chavalis paintalis chhiyalis saintalis adtalis unchas pachaas/pachas/pachaas
  ikyavan bavan tirpan chauvan pachpan chhappan sattavan atthavan unsath saath/sath
  iksath basath tirsath chausath painsath chhiyasath sadsath adsath unhattar sattar
  ikhattar bahattar tihattar chauhattar pachhattar/pachattar/pichhattar chhihattar satattar athattar unasi assi
  ikyasi bayasi tirasi chaurasi pachasi chhiyasi sattasi atthasi navasi nabbe
  ikyanve banve tiranve chauranve pachanve chhiyanve sattanve atthanve ninyanve"""),
    (1, 1, """एक दो तीन चार पांच छह/छः/छे सात आठ नौ दस
  ग्यारह बारह तेरह चौदह पंद्रह/पन्द्रह सोलह सत्रह अठारह उन्नीस बीस
  इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस
  इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस
  इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास
  इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ
  इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर
  इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी
  इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे
  इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे"""),
    (1, 1, """one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
  sixteen seventeen eighteen nineteen"""),
    (20, 10, """twenty thirty forty/fourty fifty sixty seventy eighty ninety"""),
]
UNITS = {}
for _from, _step, _text in _COUNTS:
    for _i, _spellings in enumerate(_text.split()):
        for _s in _spellings.split("/"):
            UNITS[fold(_s)] = _from + _i * _step
UNITS.update(dict.fromkeys(_set("dedh डेढ़"), 1.5))
UNITS.update(dict.fromkeys(_set("dhai dhaai ढाई"), 2.5))
SCALES = {
    **dict.fromkeys(_set("sau hundred सौ"), 100),
    **dict.fromkeys(_set("hazaar hazar hajaar hajar thousand हज़ार"), 1000),
    **dict.fromkeys(_set("lakh लाख"), 100_000),
}
PARTS = {
    **dict.fromkeys(_set("saade sadhe saadhe साढ़े"), 0.5),
    **dict.fromkeys(_set("sava sawa सवा"), 0.25),
    **dict.fromkeys(_set("paune पौने"), -0.25),
}
RUPEES = _set("""rs rupee rupees rupaye rupay rupaiye rupaya rupaiya rupe रुपये रुपए रुपया रूपये रुपयों""")
GOODS = _set("""kg kgs kilo kilos g gm gms gram grams l ltr litre litres liter liters ml packet packets
  pkt piece pieces pcs dozen bottle bottles st nd rd th floor din days day baje am pm
  किलो ग्राम लीटर पैकेट दर्जन बोतल दिन बजे""")


def _counts(w, i):
    """Also ordinary words ("likh do", "ke saath"), so they need a number or rupees beside them."""
    after = w[i + 1] if i + 1 < len(w) else ""
    if w[i] in ("do", "दो"):
        return after in SCALES or after in RUPEES or after in GOODS
    if w[i] in ("saath", "sath"):
        return (i > 0 and w[i - 1] in SCALES) or after in RUPEES
    return True


def said(text):
    """Every whole number in a sentence, in order. Counts of goods are left out: "2 kg", "3 packet"."""
    w, found, i = words(text), [], 0
    while i < len(w):
        start, total, current, part, last = i, 0, 0, 0, ""
        while i < len(w):
            word = w[i]
            digits = bool(re.fullmatch(r"\d+(_\d+)?", word))
            unit = float(word.replace("_", ".")) if digits else UNITS.get(word) if _counts(w, i) else None
            if word in PARTS and not part and last in ("", "scale"):
                part = PARTS[word]
            elif unit is not None and (last in ("", "scale") or (last == "tens" and unit < 10)):
                current += unit
                last = "tens" if not digits and unit >= 20 and unit % 10 == 0 else "unit"
            elif word in SCALES and last != "scale":
                total += ((current or 1) + part) * SCALES[word]
                current, part, last = 0, 0, "scale"
            elif not (word == "and" and last == "scale" and i + 1 < len(w) and w[i + 1] in UNITS):
                break
            i += 1
        if not last:
            i = start + 1
            continue
        value = total + current
        if not part and value == int(value) and not (i < len(w) and w[i] in GOODS):
            found.append(int(value))
    return found


HINGLISH = _set("""ne ko ka ki ke se hai hain diya diye dia liya liye li le lo do kar karo karna likh likho likhdo aur
  kitna kitne baaki udhaar udhar wapas wala wali wale nahi haan kal aaj poora poore pura pure saara saare sab hata naya
  rupaye rupay rupaiye paise usne uska usko wahi abhi phir mein""")


def language(text, heard=""):
    """
    What to answer in: "hi" (Hindi letters), "hinglish" (Hindi in English letters) or "en".
    heard: the language the speech to text service recognised, if it was speech.
    """
    letters = [c for c in text if c.isalpha()]
    hindi = sum(has_hindi(c) for c in letters)
    if hindi and hindi * 4 >= len(letters):
        return "hi"
    if (heard or "").lower() in ("hindi", "urdu", "hi", "ur") or sum(x in HINGLISH for x in words(text)) >= 2:
        return "hinglish"
    return "en"
