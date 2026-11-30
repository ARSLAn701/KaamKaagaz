"""Deterministic local extraction engine for KaamKaagaz.

Parses Hinglish / Hindi / Marathi spoken transcripts into the structured
receipt schema WITHOUT any external API call.

Rules enforced here (per spec):
  * Only information supported by the transcript is extracted.
  * Never invent a price, never assume payment received or a warranty.
  * Missing information is reported as missing, never as zero.
  * Totals are computed from line items; a spoken total that disagrees is
    flagged in `uncertain_fields`, never silently overwritten.
  * The original transcript (and its language) is preserved.
"""
import re

# ---------------------------------------------------------------------------
# Normalisation helpers
# ---------------------------------------------------------------------------

DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

# Common Devanagari words -> Latin equivalents (so Hindi/Marathi input in
# Devanagari script is parsed the same way as Hinglish).
DEVANAGARI_WORDS = {
    "रुपये": "rupaye", "रुपए": "rupaye", "रू": "rupaye",
    "गैस": "gas", "स्विच": "switch", "तार": "wiring", "नल": "tap",
    "पाइप": "pipe", "वॉशर": "washer", "कैपेसिटर": "capacitor",
    "लेबर": "labour", "मजदूरी": "mazdoori", "मजदुरी": "mazdoori",
    "दिन": "din", "महीना": "mahina", "महीने": "mahina",
    "नकद": "cash", "वारंटी": "warranty", "गारंटी": "warranty",
    "काम": "kaam", "मरम्मत": "repair", "बदला": "replace",
    "भरा": "refill", "किया": "kiya", "की": "ki",
    "एक": "ek", "दो": "do", "तीन": "teen", "चार": "chaar",
    "पाँच": "paanch", "पांच": "paanch", "छह": "chhe", "सात": "saat",
    "आठ": "aath", "नौ": "nau", "दस": "das", "सौ": "sau",
    "हजार": "hazaar", "हज़ार": "hazaar", "लाख": "lakh",
    "एसी": "ac", "फ्रिज": "fridge", "पंखा": "fan", "बोर्ड": "board",
    "बिजली": "electric", "टोटल": "total", "कुल": "total",
    "मिला": "mila", "दिया": "diya", "भुगतान": "payment",
}

NUMBER_WORDS = {
    "ek": 1, "one": 1, "do": 2, "don": 2, "two": 2, "teen": 3, "three": 3,
    "chaar": 4, "four": 4, "paanch": 5, "paach": 5, "five": 5,
    "chhe": 6, "sahaa": 6, "six": 6, "saat": 7, "seven": 7,
    "aath": 8, "eight": 8, "nau": 9, "nine": 9, "das": 10, "daha": 10, "ten": 10,
    "gyarah": 11, "baarah": 12, "terah": 13, "chaudah": 14, "pandrah": 15,
    "solah": 16, "satrah": 17, "atharah": 18, "unnis": 19, "bees": 20,
    "ikkees": 21, "baees": 22, "teees": 23, "chaubees": 24, "pachchees": 25,
    "chhabbees": 26, "sattaees": 27, "atthaees": 28, "untees": 29, "tees": 30,
    "iktis": 31, "battees": 32, "tantees": 33, "chauntees": 34, "paintees": 35,
    "chhattees": 36, "saintees": 37, "arthees": 38, "untalees": 39, "chaalis": 40,
    "iktalis": 41, "bayalis": 42, "tentalis": 43, "chauvalis": 44, "paintalis": 45,
    "chhiyalis": 46, "saintalis": 47, "adtalis": 48, "unchaas": 49, "pachaas": 50,
    "ikyaavan": 51, "baavan": 52, "tirpan": 53, "chauvan": 54, "pachpan": 55,
    "chhappan": 56, "sattaavan": 57, "atthaavan": 58, "unsath": 59, "saath": 60,
    "iksath": 61, "baasath": 62, "tresath": 63, "chaunsath": 64, "painsath": 65,
    "chhiyasath": 66, "sadsath": 67, "adsath": 68, "unahattar": 69, "sattar": 70,
    "ikhattar": 71, "bahattar": 72, "tihattar": 73, "chauhattar": 74,
    "pachhattar": 75, "chhihattar": 76, "sathattar": 77, "athhattar": 78,
    "unyaasi": 79, "assi": 80, "ikyaasi": 81, "bayaasi": 82, "tiraasi": 83,
    "chauraasi": 84, "pachasi": 85, "chhiyaasi": 86, "sataasi": 87,
    "athaasi": 88, "navasi": 89, "nabbe": 90, "ikyaanve": 91,
    "baanve": 92, "tiraanve": 93, "chauraanve": 94, "pachaanve": 95,
    "chhiyaanve": 96, "sataanve": 97, "athaaanve": 98, "ninyaanve": 99,
}

MULTIPLIERS = {"sau": 100, "she": 100, "hazaar": 1000, "lakh": 100000}


def normalize_text(text: str) -> str:
    """Lowercase, convert Devanagari digits/words, unify currency words."""
    if not text:
        return ""
    t = text.translate(DEVANAGARI_DIGITS)
    for dev, lat in DEVANAGARI_WORDS.items():
        t = t.replace(dev, f" {lat} ")
    t = t.lower()
    t = t.replace("₹", " rupaye ")
    t = t.replace("rs.", " rupaye ").replace("rs ", " rupaye ")
    t = t.replace("rupees", " rupaye ").replace("rupee", " rupaye ")
    t = t.replace(",", "")
    t = re.sub(r"[^a-z0-9\s\.]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def _number_word_value(tokens, i):
    """Parse a number-word sequence starting at index i.
    Returns (value, next_index) or (None, i). Handles 'do sau', 'dedh sau',
    'ek hazaar do sau', 'paanch sau', etc."""
    n = len(tokens)
    if i >= n:
        return None, i
    # "dedh sau" = 150, "dedh hazaar" = 1500
    if tokens[i] == "dedh" and i + 1 < n and tokens[i + 1] in MULTIPLIERS:
        return int(1.5 * MULTIPLIERS[tokens[i + 1]]), i + 2
    if tokens[i] not in NUMBER_WORDS and tokens[i] not in MULTIPLIERS:
        return None, i
    result = 0
    current = 0
    j = i
    while j < n:
        tok = tokens[j]
        if tok in NUMBER_WORDS:
            current += NUMBER_WORDS[tok]
            j += 1
        elif tok in MULTIPLIERS:
            mult = MULTIPLIERS[tok]
            if mult == 100:
                current = (current or 1) * 100
            else:
                result += (current or 1) * mult
                current = 0
            j += 1
        else:
            break
    result += current
    return (result if result else None), j


def convert_number_words(text: str) -> str:
    """Replace Hindi/Marathi number-word sequences with digits."""
    tokens = text.split()
    out = []
    i = 0
    while i < len(tokens):
        val, nxt = _number_word_value(tokens, i)
        if val is not None and nxt > i:
            out.append(str(val))
            i = nxt
        else:
            out.append(tokens[i])
            i += 1
    return " ".join(out)


# ---------------------------------------------------------------------------
# Domain vocabulary
# ---------------------------------------------------------------------------

# canonical item name -> list of trigger phrases (checked in order)
ITEM_KEYWORDS = [
    ("Gas refill", ["gas refill", "gas bharna", "gas bhara", "gas"]),
    ("Capacitor", ["capacitor"]),
    ("Switch", ["switches", "switch"]),
    ("Wiring", ["wiring", "wire"]),
    ("Washer", ["washer"]),
    ("Tap", ["tap", "nal"]),
    ("Pipe", ["pipe"]),
    ("Compressor", ["compressor"]),
    ("Motor", ["motor"]),
    ("Fan", ["fan"]),
    ("Bulb", ["bulb"]),
    ("Socket", ["socket"]),
    ("Fuse", ["fuse"]),
    ("Board", ["switchboard", "board"]),
    ("Valve", ["valve"]),
    ("Pump", ["pump"]),
    ("Filter", ["filter"]),
    ("Coil", ["coil"]),
    ("PCB", ["pcb"]),
    ("Thermostat", ["thermostat"]),
    ("Remote", ["remote"]),
]

LABOUR_WORDS = ["labour", "mazdoori", "majdoori", "labour charge", "service charge",
                "kaam ka charge", "fitting charge", "visit charge"]

CATEGORY_KEYWORDS = {
    "AC Repair": ["ac", "air conditioner", "gas refill", "capacitor", "cooling",
                  "compressor", "coil"],
    "Plumbing": ["tap", "nal", "leak", "leakage", "pipe", "washer", "drain",
                 "flush", "toilet", "sink"],
    "Electrical": ["switch", "wiring", "board", "socket", "light", "fan",
                   "bulb", "fuse", "electric", "bijli", "plug", "mcb"],
    "Appliance Repair": ["fridge", "refrigerator", "washing machine", "mixer",
                         "tv", "television", "microwave", "geyser", "oven",
                         "chimney", "cooler"],
}

PROBLEM_WORDS = ["kharab", "problem", "kaam nahi", "nahi chal", "band ho gaya",
                 "band hai", "leak", "leakage", "damage", "tut", "jal gaya",
                 "aawaz", "noise", "paani", "nahi aa raha", "cooling nahi"]

CATEGORY_DEFAULT_PROBLEM = {
    "AC Repair": "AC required repair",
    "Plumbing": "Plumbing work required",
    "Electrical": "Electrical work required",
    "Appliance Repair": "Appliance repair required",
    "Other": "Service required",
}


def _find_amount_after(text: str, start: int, window: int = 40):
    """Find the first amount (digits, optionally followed by 'rupaye') within
    `window` characters after position `start`. Returns (amount, end_pos)."""
    snippet = text[start:start + window]
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:rupaye)?", snippet)
    if m:
        return float(m.group(1)), start + m.end()
    return None, None


def _find_amount_before(text: str, end: int, window: int = 40):
    snippet = text[max(0, end - window):end]
    matches = list(re.finditer(r"(\d+(?:\.\d+)?)\s*(?:rupaye)?", snippet))
    if matches:
        return float(matches[-1].group(1))
    return None


def suggest_category(text: str, current: str = None):
    """Score keyword hits; return (category, score). Keeps an explicitly
    chosen category unless the text strongly suggests another."""
    scores = {c: 0 for c in CATEGORY_KEYWORDS}
    for cat, words in CATEGORY_KEYWORDS.items():
        for w in words:
            if w in text:
                scores[cat] += 2 if len(w.split()) > 1 else 1
    best = max(scores, key=lambda c: scores[c])
    if scores[best] == 0:
        return (current or "Other"), 0
    return best, scores[best]


def _work_label(item: str, text: str) -> str:
    if any(v in text for v in ["replace", "badla", "badal", "change"]):
        return f"{item} replacement"
    if any(v in text for v in ["refill", "bharna", "bhara", "bhar"]):
        return f"{item} refill"
    if any(v in text for v in ["repair", "thik", "fix", "marammat", "saaf"]):
        return f"{item} repair"
    if any(v in text for v in ["lagaya", "install", "fit"]):
        return f"{item} installation"
    return f"{item} work"


def extract(transcript: str, existing: dict = None):
    """Main entry point. Returns the spec-schema extraction dict."""
    existing = existing or {}
    original = transcript or ""
    text = convert_number_words(normalize_text(original))

    result = {
        "customer": {"name": existing.get("customer_name", ""),
                     "phone": existing.get("customer_phone", "")},
        "service": {"category": existing.get("category", "") or "",
                    "reported_problem": "",
                    "work_performed": []},
        "materials": [],
        "charges": {"labour": None, "additional": None, "subtotal": None, "total": None},
        "payment": {"status": "unknown", "method": "unknown", "amount_received": None},
        "warranty": {"duration": None, "unit": None, "terms": ""},
        "extraction": {"missing_fields": [], "uncertain_fields": [], "needs_review": True},
    }
    missing = result["extraction"]["missing_fields"]
    uncertain = result["extraction"]["uncertain_fields"]

    # -- customer name from "X ke ghar" (best effort, original casing) -------
    name_match = re.search(r"([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\s+ke ghar", original)
    if name_match and not result["customer"]["name"]:
        result["customer"]["name"] = name_match.group(1).strip()

    # -- category -------------------------------------------------------------
    suggested, score = suggest_category(text, result["service"]["category"])
    if result["service"]["category"] in ("", "Other") or score >= 3:
        result["service"]["category"] = suggested
    category = result["service"]["category"] or "Other"

    # -- materials: item phrase -> nearest amount after it --------------------
    used_spans = []
    for canonical, triggers in ITEM_KEYWORDS:
        for trig in triggers:
            for m in re.finditer(r"\b" + re.escape(trig) + r"\b", text):
                amount, _end = _find_amount_after(text, m.end())
                # only accept the amount if it is close and not already used
                if amount is not None and not any(
                        abs(amount - u) < 0.01 and abs(m.start() - s) < 60
                        for u, s in used_spans):
                    # avoid double-counting the same trigger twice
                    if any(mat["name"] == canonical and mat["price"] == amount
                           for mat in result["materials"]):
                        continue
                    result["materials"].append({
                        "name": canonical, "quantity": 1, "unit": "pc",
                        "price": amount,
                    })
                    used_spans.append((amount, m.start()))
                else:
                    # item mentioned, price not found -> material with unknown price
                    if not any(mat["name"] == canonical for mat in result["materials"]):
                        result["materials"].append({
                            "name": canonical, "quantity": 1, "unit": "pc",
                            "price": None,
                        })
                break  # one match per trigger is enough
            else:
                continue
            break

    # -- labour ----------------------------------------------------------------
    labour = None
    for lw in LABOUR_WORDS:
        for m in re.finditer(r"\b" + re.escape(lw) + r"\b", text):
            amt, _ = _find_amount_after(text, m.end())
            if amt is None:
                amt = _find_amount_before(text, m.start())
            if amt is not None:
                labour = amt
                break
        if labour is not None:
            break
    result["charges"]["labour"] = labour

    # -- work performed --------------------------------------------------------
    work_items = []
    for mat in result["materials"]:
        label = _work_label(mat["name"], text)
        if label not in work_items:
            work_items.append(label)
    # generic category-level work ("ac repair kiya", "tap leakage repair")
    for verb in ["repair kiya", "repair", "thik kiya", "fix kiya"]:
        if verb in text:
            generic = f"{category} work"
            if generic not in work_items and not work_items:
                work_items.append(generic)
            break
    if not work_items:
        work_items = [f"{category} work"]
    result["service"]["work_performed"] = work_items

    # -- reported problem -------------------------------------------------------
    problem = ""
    for pw in PROBLEM_WORDS:
        idx = text.find(pw)
        if idx != -1:
            # take a short window around the problem word
            start = max(0, idx - 30)
            frag = text[start:idx + len(pw)].strip()
            frag = re.sub(r"^(ke ghar|ghar|ka|ki|ko)\s+", "", frag)
            problem = frag.strip().capitalize()
            break
    if not problem:
        problem = CATEGORY_DEFAULT_PROBLEM.get(category, "Service required")
    result["service"]["reported_problem"] = problem

    # -- totals -----------------------------------------------------------------
    spoken_total = None
    m_total = re.search(r"\btotal\b[^0-9]{0,12}(\d+(?:\.\d+)?)", text)
    if m_total:
        spoken_total = float(m_total.group(1))
    else:
        m_total2 = re.search(r"\bkul\b[^0-9]{0,12}(\d+(?:\.\d+)?)", text)
        if m_total2:
            spoken_total = float(m_total2.group(1))

    material_sum = sum(m["price"] for m in result["materials"] if m["price"] is not None)
    labour_val = labour or 0
    computed = material_sum + labour_val
    has_priced = (any(m["price"] is not None for m in result["materials"])
                  or labour is not None)
    subtotal = computed if has_priced else None
    result["charges"]["subtotal"] = subtotal
    result["charges"]["total"] = computed if subtotal is not None else None
    result["spoken_total"] = spoken_total

    if spoken_total is not None and computed is not None and abs(spoken_total - computed) > 0.01:
        uncertain.append(
            f"Spoken total is ₹{spoken_total:,.0f} but listed charges add up to "
            f"₹{computed:,.0f}. Please verify."
        )
    if spoken_total is not None and subtotal is None:
        # only a total was spoken, no line items
        result["charges"]["total"] = spoken_total
        result["charges"]["subtotal"] = spoken_total

    # -- payment -----------------------------------------------------------------
    pay = result["payment"]
    if any(w in text for w in ["upi", "phonepe", "gpay", "google pay", "paytm"]):
        pay["method"] = "upi"
    elif "online" in text:
        pay["method"] = "online"
    elif "card" in text:
        pay["method"] = "card"
    elif any(w in text for w in ["cash", "nagad", "rokad"]):
        pay["method"] = "cash"

    if any(w in text for w in ["baad mein", "udhaar", "nahi mila", "not received",
                               "pending", "baaki hai", "unpaid", "payment nahi"]):
        pay["status"] = "unpaid"
    elif any(w in text for w in ["mil gaya", "mila", "paid", "de diya", "payment ho gaya",
                                 "payment mil gaya", "paise mil gaye"]):
        pay["status"] = "paid"
        if result["charges"]["total"] is not None:
            pay["amount_received"] = result["charges"]["total"]
    # explicit received amount: "1500 mila" / "1500 rupaye mile"
    m_recv = re.search(r"(\d+(?:\.\d+)?)\s*(?:rupaye)?\s*(mila|mile|mil gaye|received)", text)
    if m_recv:
        pay["amount_received"] = float(m_recv.group(1))
        if pay["status"] == "unknown":
            pay["status"] = "partially_paid" if (
                result["charges"]["total"] is not None
                and float(m_recv.group(1)) < result["charges"]["total"]) else "paid"

    # -- warranty -----------------------------------------------------------------
    wm = re.search(r"(\d+)\s*(din|days?|day)\s*(?:ki\s*)?warranty", text)
    if not wm:
        wm = re.search(r"warranty[^0-9]{0,10}(\d+)\s*(din|days?|day)", text)
    if not wm:
        wm = re.search(r"(\d+)\s*(mahina|mahine|months?|month)\s*(?:ki\s*)?warranty", text)
    if wm:
        dur = int(wm.group(1))
        unit_word = wm.group(2)
        if unit_word.startswith("mahina") or unit_word.startswith("month"):
            result["warranty"] = {"duration": dur, "unit": "months",
                                  "terms": f"{dur} month warranty"}
        else:
            result["warranty"] = {"duration": dur, "unit": "days",
                                  "terms": f"{dur} day warranty"}
    elif "warranty nahi" in text or "no warranty" in text:
        result["warranty"] = {"duration": None, "unit": None,
                              "terms": "No warranty provided"}

    # -- missing / uncertain -------------------------------------------------------
    for mat in result["materials"]:
        if mat["price"] is None:
            missing.append(f"material_price:{mat['name']}")
    if labour is None:
        missing.append("labour_charge")
    if result["warranty"]["duration"] is None and not result["warranty"]["terms"]:
        missing.append("warranty")
    if pay["status"] == "unknown":
        missing.append("payment_status")
    if result["charges"]["total"] is None:
        missing.append("total")
    if not result["customer"]["name"]:
        missing.append("customer_name")

    result["extraction"]["needs_review"] = bool(missing or uncertain)
    return result
