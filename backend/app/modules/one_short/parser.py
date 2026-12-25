"""Reads a captain's one-line request, e.g. "Need 1 fast bowler tomorrow at 7 AM, Sector 150 Noida, ₹650 per player".

Deterministic: plain pattern matching, no model and no network. It only *reads* the sentence. Nothing here changes
a match; the caller compares what was read with the real match and asks the captain about any difference.

What it understands
- how many: a number or number-word that sits next to a role or the word "player(s)" ("need 2 batters"). A number
  that belongs to a place ("Sector 150") or to a time or fee is never a count.
- role: pacer / fast bowler / seamer, spinner, bowler, keeper / wicketkeeper / wk, batter / batsman / opener,
  all-rounder. They map onto the app's four roles; "fast" and "spin" are kept as a detail for ranking and labels.
- date: today, tonight, tomorrow, day after tomorrow, weekday names, "22 Dec", "Dec 22", "22/12".
- time: "7 AM", "7:30pm", "19:00". A bare "at 7" is reported as unclear (morning or evening?).
- fee: "₹650", "Rs 650", "650 rupees", "650/-", and "free" / "no fee". An unstated fee stays unknown (None),
  which is different from free (0). Amounts are held in paise, like every other amount in the app.
- place: whatever is left once the parts above are taken out.
- more than one kind of player: "1 fast bowler and 1 keeper" gives two needs, each with its own count.
- search distance: "within 15 km".
- part of the day: morning, afternoon, evening, night. "Sunday morning at 7" is 7 AM; a bare "at 7" stays unclear.
- common Hinglish: ek / do / teen / char / paanch next to a role, chahiye, aaj (today), kal (read as tomorrow and
  reported, because it can also mean yesterday), parso, subah / dopahar / shaam / raat, "7 baje".

``rewrite`` puts a changed list of needs back into the captain's sentence without touching the rest of it.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.modules.availability.city_points import CITY_POINTS

NUMBER_WORDS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
NUMBER_WORDS |= {"seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11}
NUMBER_WORDS |= {"ek": 1, "do": 2, "teen": 3, "char": 4, "chaar": 4, "paanch": 5}  # Hinglish, only next to a role
#: (pattern, app role, detail, label). Order matters: the more specific phrase is tried first.
ROLE_PATTERNS: list[tuple[str, str, str | None, str]] = [
    # "keeper-batter" is one player, not two
    (
        r"(?:wicket[- ]?)?keeper[- ]?(?:batters?|batsm[ae]n)|wk[- ]?(?:batters?|batsm[ae]n)",
        "wicketkeeper",
        None,
        "Wicketkeeper",
    ),
    (
        r"fast[- ]bowlers?|pace[- ]bowlers?|pacers?|seamers?|medium[- ]pacers?|quicks?|tez gendbaaz",
        "bowler",
        "fast",
        "Fast bowler",
    ),
    (r"spin[- ]bowlers?|spinners?|off[- ]?spinners?|leg[- ]?spinners?", "bowler", "spin", "Spinner"),
    (r"wicket[- ]?keepers?|keepers?|wk", "wicketkeeper", None, "Wicketkeeper"),
    (r"all[- ]?rounders?", "all_rounder", None, "All-rounder"),
    (r"batters?|batsm[ae]ns?|batswom[ae]n|openers?|ballebaaz", "batsman", None, "Batter"),
    (r"bowlers?|gendbaaz", "bowler", None, "Bowler"),
]
#: how a need is written inside a sentence ("1 keeper", "2 fast bowlers")
PHRASE = {"Wicketkeeper": "keeper"}
DAY_PARTS = {
    "morning": r"morning|subah|savere|subha",
    "afternoon": r"afternoon|dopahar|dopeher",
    "evening": r"evening|shaam|sham",
    "night": r"night|tonight|raat",
}
ROLE_LABELS = {"bowler": "Bowler", "batsman": "Batter", "wicketkeeper": "Wicketkeeper", "all_rounder": "All-rounder"}
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_NUM = r"(\d{1,2}|" + "|".join(NUMBER_WORDS) + r")"
_FILLER = re.compile(
    r"\b(need|needed|want|wanted|looking|for|require|required|short|of|more|players?|at|in|near|on|the|this|next|"
    r"please|pls|we|are|is|i|am|and|a|an|by|from|ground|match|game|urgently|urgent|asap|morning|afternoon|"
    r"evening|night|one|two|three|someone|somebody|anyone|anybody|person|guy|good|decent|"
    r"chahiye|chaiye|chahie|chahiyen?|ke|liye|mein|me|ka|ki|ko|hai|hain|ho|aur|ek|do|teen|subah|subha|savere|"
    r"shaam|sham|dopahar|raat|baje|aaj|kal|parso|fees?|after|before|around|within|with|plus|log|bande|koi|"
    r"only|also|can|you|find|get|us|our|my|team|squad)\b",
    re.I,
)


@dataclass
class Need:
    """One kind of player and how many of them."""

    role: str
    detail: str | None = None
    count: int = 1
    explicit: bool = False  # the sentence gave the number

    @property
    def label(self) -> str:
        return label_for(self.role, self.detail) or "Player"


@dataclass
class Draft:
    text: str
    count: int | None = None
    needs: list[Need] = field(default_factory=list)
    role_span: tuple[int, int] | None = None  # where the needs sit in ``text``, when they sit together
    day_part: str | None = None  # "morning" | "afternoon" | "evening" | "night"
    radius_km: int | None = None
    role: str | None = None
    role_detail: str | None = None
    role_label: str | None = None
    on: date | None = None
    at: time | None = None
    start_at: datetime | None = None  # timezone-aware, in the match timezone
    fee_paise: int | None = None  # None = not stated; 0 = free
    fee_basis: str | None = None  # "per_player" | "total" | None
    place: str | None = None
    city: str | None = None
    unclear: list[str] = field(default_factory=list)  # e.g. "time_am_pm"


def label_for(role: str | None, detail: str | None) -> str | None:
    if role == "bowler" and detail == "fast":
        return "Fast bowler"
    if role == "bowler" and detail == "spin":
        return "Spinner"
    return ROLE_LABELS.get(role or "")


def phrase(needs: list[tuple[str, str | None, int]]) -> str:
    """ "1 fast bowler and 2 keepers": the needs as they are written in a sentence."""
    parts = []
    for role, detail, n in needs:
        label = label_for(role, detail) or "Player"
        word = PHRASE.get(label, label.lower())
        parts.append(f"{n} {word}{'' if n == 1 else 's'}")
    if len(parts) <= 1:
        return "".join(parts)
    return ", ".join(parts[:-1]) + " and " + parts[-1]


def _hour_in(part: str | None, hour: int) -> int | None:
    """The 24-hour value of "7" said with "morning" / "evening"; None when it is still not clear."""
    if part == "morning" and 1 <= hour <= 11:
        return hour
    if part == "afternoon" and (hour == 12 or 1 <= hour <= 6):
        return 12 if hour == 12 else hour + 12
    if part == "evening" and 4 <= hour <= 11:
        return hour + 12
    if part == "night" and 6 <= hour <= 11:
        return hour + 12
    return None


# Speech typed by a phone in Hindi arrives in Devanagari. These words are put into the Roman spellings the rules
# below already read; anything else in Devanagari is left alone (and so is not understood, never guessed).
_DEVANAGARI = re.compile(r"[\u0900-\u097f]")
_HINDI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
HINDI_WORDS = {
    "एक": "ek",
    "दो": "do",
    "तीन": "teen",
    "चार": "char",
    "पांच": "paanch",
    "पाँच": "paanch",
    "चाहिए": "chahiye",
    "चाहिये": "chahiye",
    "चाहिएं": "chahiye",
    "मुझे": "mujhe",
    "हमें": "mujhe",
    "और": "aur",
    "आज": "aaj",
    "कल": "kal",
    "परसों": "parso",
    "सुबह": "subah",
    "दोपहर": "dopahar",
    "शाम": "shaam",
    "रात": "raat",
    "बजे": "baje",
    "के": "ke",
    "अंदर": "andar",
    "भीतर": "andar",
    "किलोमीटर": "km",
    "किमी": "km",
    "रुपये": "rupees",
    "रुपए": "rupees",
    "फ्री": "free",
    "मुफ्त": "free",
    "गेंदबाज": "gendbaaz",
    "गेंदबाज़": "gendbaaz",
    "तेज": "tez",
    "तेज़": "tez",
    "बल्लेबाज": "ballebaaz",
    "बल्लेबाज़": "ballebaaz",
    "कीपर": "keeper",
    "विकेटकीपर": "wicketkeeper",
    "ऑलराउंडर": "all-rounder",
    "आलराउंडर": "all-rounder",
    "ऑलराउंडर्स": "all-rounders",
    "बॉलर": "bowler",
    "बोलर": "bowler",
    "बॉलर्स": "bowlers",
    "बैटर": "batter",
    "बैटर्स": "batters",
    "बैट्समैन": "batsman",
    "फास्ट": "fast",
    "स्पिनर": "spinner",
    "स्पिन": "spin",
    "प्लेयर": "player",
    "प्लेयर्स": "players",
    "खिलाड़ी": "players",
    "खिलाडी": "players",
    "रविवार": "sunday",
    "इतवार": "sunday",
    "संडे": "sunday",
    "सोमवार": "monday",
    "मंडे": "monday",
    "मंगलवार": "tuesday",
    "बुधवार": "wednesday",
    "गुरुवार": "thursday",
    "शुक्रवार": "friday",
    "शनिवार": "saturday",
    "सैटरडे": "saturday",
    "नीड": "need",
    "मॉर्निंग": "morning",
    "इवनिंग": "evening",
    "टुमॉरो": "tomorrow",
    "टुडे": "today",
}


def romanise(text: str) -> str:
    """Hindi-script words this reader knows, in the Roman spelling it reads. Other text is unchanged."""
    if not _DEVANAGARI.search(text):
        return text
    words = re.split(r"(\s+|[,.;!?।])", text.translate(_HINDI_DIGITS))
    return "".join(HINDI_WORDS.get(w, w) for w in words)


def rewrite(text: str, needs: list[tuple[str, str | None, int]], now: datetime, tz: str = "Asia/Kolkata") -> str | None:
    """``text`` with its players changed to ``needs`` and every other word kept.

    Returns None when that cannot be done without risking the meaning (the sentence names no player, or names
    them in separate places); the caller then keeps the sentence as written and holds the needs beside it.
    """
    if _DEVANAGARI.search(text or ""):
        return None  # a sentence in Hindi script is never rewritten in English words
    d = parse(text, now, tz)
    said = phrase(needs)
    if not d.text:
        return f"Need {said}." if said else ""
    if d.role_span is None:
        return None
    start, end = d.role_span
    if said:
        return d.text[:start] + said + d.text[end:]
    rest = _FILLER.sub(" ", d.text[:start] + " " + d.text[end:])
    return None if re.search(r"[A-Za-z0-9]", rest) else ""


def parse(text: str, now: datetime, tz: str = "Asia/Kolkata") -> Draft:
    """Read ``text``. ``now`` is the current moment; relative days are worked out in ``tz``."""
    zone = ZoneInfo(tz)
    local_now = now.astimezone(zone)
    raw = " ".join((text or "").split())[:300]
    d = Draft(text=raw)
    used: list[tuple[int, int]] = []
    low = romanise(raw).lower()

    def take(m: re.Match[str]) -> None:
        used.append(m.span())

    def free(m: re.Match[str]) -> bool:
        return not any(m.start() < e and s < m.end() for s, e in used)

    # --- fee (before counts and times, so its digits are never read as something else)
    money = re.search(r"(?:₹|\brs\.?|\binr)\s*(\d[\d,]*)(?:\s*/-)?|\b(\d[\d,]*)\s*(?:rs\b\.?|rupees?\b|/-|₹)", low)
    if money:
        d.fee_paise = int((money.group(1) or money.group(2)).replace(",", "")) * 100
        take(money)
    else:
        nofee = re.search(r"\b(free|no fees?|no charges?|without fees?)\b", low)
        if nofee:
            d.fee_paise = 0
            take(nofee)
    basis = re.search(r"\b(per|a|each)\s*(player|head|person)\b|\beach\b|\b(pp|ph)\b", low)
    total = re.search(r"\b(total|in all|altogether)\b", low)
    if basis and d.fee_paise is not None:
        d.fee_basis = "per_player"
        take(basis)
    elif total and d.fee_paise is not None:
        d.fee_basis = "total"
        take(total)

    # --- search distance ("within 15 km"), before anything else can read its digits
    far = re.search(r"\b(?:(?:within|under|upto|up to|inside)\s+)?(\d{1,2})\s*(?:kms?|kilomet(?:er|re)s?)\b", low)
    if far:
        d.radius_km = int(far.group(1))
        take(far)

    # --- part of the day
    for part, spoken in DAY_PARTS.items():
        if re.search(rf"\b(?:{spoken})\b", low):
            d.day_part = part
            break

    # --- players: every role named, each with an optional count just before it
    found: list[tuple[int, int, Need, str | None]] = []
    for pattern, role, detail, _label in ROLE_PATTERNS:
        for rm in re.finditer(
            rf"(?:\b{_NUM}\s+(?:more\s+|extra\s+|good\s+)?)?(?:\b(left|right)[- ]?arm(?:er)?\s+)?\b({pattern})\b", low
        ):
            if not free(rm):
                continue
            qty = (NUMBER_WORDS.get(rm.group(1)) or int(rm.group(1))) if rm.group(1) else 1
            found.append((rm.start(), rm.end(), Need(role, detail, qty, bool(rm.group(1))), rm.group(2)))
            take(rm)
    found.sort(key=lambda f: f[0])
    for _s, _e, need, arm in found:
        same = next((x for x in d.needs if (x.role, x.detail) == (need.role, need.detail)), None)
        if same:
            same.count, same.explicit = same.count + need.count, same.explicit or need.explicit
        else:
            d.needs.append(need)
        if arm and "bowling_arm" not in d.unclear:
            d.unclear.append("bowling_arm")  # left-arm / right-arm is read but not used to choose players
    if found:
        gaps = [low[a[1] : b[0]] for a, b in zip(found, found[1:], strict=False)]
        if all(re.fullmatch(r"[\s,&+]*(?:(?:and|aur|plus|or)\b)?[\s,]*", g) for g in gaps):
            d.role_span = (found[0][0], found[-1][1])
    generic = (
        re.search(rf"\b{_NUM}\s+short\b", low)
        or re.search(rf"\b{_NUM}\s+(?:more\s+|extra\s+)?(?:players?|log|bande)\b", low)
        or re.search(rf"\b(?:need|want|short of|short by|require)\s+{_NUM}\b(?!\s*(?:am|pm|:))", low)
    )
    if generic and free(generic) and not any(n.explicit for n in d.needs) and len(d.needs) <= 1:
        d.count = NUMBER_WORDS.get(generic.group(1)) or int(generic.group(1))
        take(generic)
        if d.needs:
            d.needs[0].count, d.needs[0].explicit = d.count, True
    if d.needs:
        first = d.needs[0]
        d.role, d.role_detail, d.role_label = first.role, first.detail, first.label
        if len(d.needs) > 1 or first.explicit:
            d.count = sum(n.count for n in d.needs)

    # --- time
    m = re.search(r"\b(?:at\s+|@\s*)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?![a-z])", low)
    if m and free(m):
        hour, minute = int(m.group(1)) % 12, int(m.group(2) or 0)
        if m.group(3).startswith("p"):
            hour += 12
        if minute < 60:
            d.at = time(hour, minute)
            take(m)
    else:
        m = re.search(r"\b(?:at\s+|@\s*)?([01]?\d|2[0-3]):([0-5]\d)\b", low)
        if m and free(m):
            d.at = time(int(m.group(1)), int(m.group(2)))
            take(m)
        else:
            m = re.search(r"\b(\d{1,2})(?:[:.]([0-5]\d))?\s*baje\b", low) or re.search(
                r"\b(?:at|@)\s*(\d{1,2})()\b(?!\s*(?:km|rs|/))", low
            )
            if m and free(m) and 1 <= int(m.group(1)) <= 12:
                h24 = _hour_in(d.day_part, int(m.group(1)))
                if h24 is None:
                    d.unclear.append("time_am_pm")  # "at 7": morning or evening? ask, never guess
                else:
                    d.at = time(h24, int(m.group(2) or 0))  # "Sunday morning at 7", "kal subah 7 baje"
                take(m)

    # --- date
    today = local_now.date()
    m = re.search(r"\bday after (?:tomorrow|tmrw|tmr)\b", low)
    if m and free(m):
        d.on = today + timedelta(days=2)
        take(m)
    if d.on is None:
        m = re.search(r"\b(tomorrow|tmrw|tmr|tomm?orow)\b", low)
        if m and free(m):
            d.on = today + timedelta(days=1)
            take(m)
    if d.on is None:
        m = re.search(r"\b(today|tonight|this (?:morning|afternoon|evening)|aaj)\b", low)
        if m and free(m):
            d.on = today
            take(m)
    if d.on is None:
        m = re.search(r"\b(kal|parson?)\b", low)
        if m and free(m):  # "kal" also means yesterday; a request is about a coming match, and the captain is told
            d.on = today + timedelta(days=1 if m.group(1) == "kal" else 2)
            d.unclear.append("kal" if m.group(1) == "kal" else "parso")
            take(m)
    if d.on is None:
        m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(" + "|".join(MONTHS) + r")[a-z]*\b", low)
        m2 = re.search(r"\b(" + "|".join(MONTHS) + r")[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b", low)
        m3 = re.search(r"\b(\d{1,2})[/-](\d{1,2})\b", low)
        day = month = None
        hit = None
        if m and free(m):
            day, month, hit = int(m.group(1)), MONTHS.index(m.group(2)) + 1, m
        elif m2 and free(m2):
            day, month, hit = int(m2.group(2)), MONTHS.index(m2.group(1)) + 1, m2
        elif m3 and free(m3):
            day, month, hit = int(m3.group(1)), int(m3.group(2)), m3
        if hit and day and month:
            try:
                guess = date(today.year, month, day)
                d.on = guess if guess >= today else date(today.year + 1, month, day)
                take(hit)
            except ValueError:
                d.unclear.append("date")
    if d.on is None:
        m = re.search(
            r"\b(?:(this|next|coming)\s+)?(" + "|".join(WEEKDAYS) + r"|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b",
            low,
        )
        if m and free(m):
            idx = next(i for i, w in enumerate(WEEKDAYS) if w.startswith(m.group(2)[:3]))
            ahead = (idx - today.weekday()) % 7
            d.on = today + timedelta(days=ahead + (7 if m.group(1) == "next" and ahead < 7 - today.weekday() else 0))
            take(m)
    if d.at is None and "time_am_pm" not in d.unclear and d.day_part:
        d.unclear.append("time_exact")  # "Sunday morning" names no hour
    if d.at is not None:
        if d.on is None:  # a time with no day means the next time the clock shows it
            d.on = today if d.at > local_now.time() else today + timedelta(days=1)
        d.start_at = datetime.combine(d.on, d.at, tzinfo=zone)

    # --- place: what is left
    chars = list(raw)
    for s, e in used:
        for i in range(s, min(e, len(chars))):
            chars[i] = "|"
    rest = _FILLER.sub(" ", "".join(chars))
    chunks = [" ".join(c.split()).strip(" .-:;") for c in re.split(r"[|,;]+", rest)]
    chunks = [c for c in chunks if re.search(r"[A-Za-z]{3}", c)]
    if chunks:
        alone = next((c for c in chunks if c.lower() in CITY_POINTS), None)  # "Sector 150, Noida"
        if alone and len(chunks) > 1:
            chunks.remove(alone)
            d.city = alone.title()
        place = max(chunks, key=len)
        words = place.split()
        for n in (2, 1):  # a known city at the end ("Sector 150 Noida") is shown apart from the locality
            tail = " ".join(words[-n:]).lower()
            city = next((c for c in CITY_POINTS if c.lower() == tail), None)
            if city and len(words) > n:
                d.city, place = city.title(), " ".join(words[:-n])
                break
            if city:
                d.city = d.city or city.title()
                break
        d.place = place[:80]
    d.role_label = d.role_label or label_for(d.role, d.role_detail)
    return d
