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
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.modules.availability.city_points import CITY_POINTS

NUMBER_WORDS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
#: (pattern, app role, detail, label). Order matters: the more specific phrase is tried first.
ROLE_PATTERNS: list[tuple[str, str, str | None, str]] = [
    (r"fast[- ]bowlers?|pace[- ]bowlers?|pacers?|seamers?|medium[- ]pacers?|quicks?", "bowler", "fast", "Fast bowler"),
    (r"spin[- ]bowlers?|spinners?|off[- ]?spinners?|leg[- ]?spinners?", "bowler", "spin", "Spinner"),
    (r"wicket[- ]?keepers?|keepers?|wk", "wicketkeeper", None, "Wicketkeeper"),
    (r"all[- ]?rounders?", "all_rounder", None, "All-rounder"),
    (r"batters?|batsm[ae]n|batswom[ae]n|openers?", "batsman", None, "Batter"),
    (r"bowlers?", "bowler", None, "Bowler"),
]
ROLE_LABELS = {"bowler": "Bowler", "batsman": "Batter", "wicketkeeper": "Wicketkeeper", "all_rounder": "All-rounder"}
WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
_NUM = r"(\d{1,2}|" + "|".join(NUMBER_WORDS) + r")"
_FILLER = re.compile(
    r"\b(need|needed|want|wanted|looking|for|require|required|short|of|more|players?|at|in|near|on|the|this|next|"
    r"please|pls|we|are|is|i|am|and|a|an|by|from|ground|match|game|urgently|urgent|asap|morning|afternoon|"
    r"evening|night|one|two|three|someone|somebody|anyone|anybody|person|guy|good|decent)\b",
    re.I,
)


@dataclass
class Draft:
    text: str
    count: int | None = None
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


def parse(text: str, now: datetime, tz: str = "Asia/Kolkata") -> Draft:
    """Read ``text``. ``now`` is the current moment; relative days are worked out in ``tz``."""
    zone = ZoneInfo(tz)
    local_now = now.astimezone(zone)
    raw = " ".join((text or "").replace("\u20b9", " ₹ ").split())[:300]
    d = Draft(text=raw)
    used: list[tuple[int, int]] = []
    low = raw.lower()

    def take(m: re.Match[str]) -> None:
        used.append(m.span())

    def free(m: re.Match[str]) -> bool:
        return not any(m.start() < e and s < m.end() for s, e in used)

    # --- fee (before counts and times, so its digits are never read as something else)
    money = re.search(r"(?:₹|\brs\.?|\binr)\s*(\d[\d,]*)(?:\s*/-)?|\b(\d[\d,]*)\s*(?:rs\b\.?|rupees?\b|/-)", low)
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

    # --- role, with an optional count just before it
    for pattern, role, detail, label in ROLE_PATTERNS:
        m = re.search(rf"(?:\b{_NUM}\s+(?:more\s+|extra\s+|good\s+)?)?\b({pattern})\b", low)
        if m and free(m):
            d.role, d.role_detail, d.role_label = role, detail, label
            if m.group(1):
                d.count = NUMBER_WORDS.get(m.group(1)) or int(m.group(1))
            take(m)
            break
    if d.count is None:
        m = (
            re.search(rf"\b{_NUM}\s+short\b", low)
            or re.search(rf"\b{_NUM}\s+(?:more\s+|extra\s+)?players?\b", low)
            or re.search(rf"\b(?:need|want|short of|short by|require)\s+{_NUM}\b(?!\s*(?:am|pm|:))", low)
        )
        if m and free(m):
            d.count = NUMBER_WORDS.get(m.group(1)) or int(m.group(1))
            take(m)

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
            m = re.search(r"\b(?:at|@)\s*(\d{1,2})\b(?!\s*(?:km|rs|/))", low)
            if m and free(m) and 1 <= int(m.group(1)) <= 12:
                d.unclear.append("time_am_pm")  # "at 7": morning or evening? ask, never guess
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
        m = re.search(r"\b(today|tonight|this (?:morning|afternoon|evening))\b", low)
        if m and free(m):
            d.on = today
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
    if (
        d.at is None
        and "time_am_pm" not in d.unclear
        and re.search(r"\b(morning|afternoon|evening|night|tonight)\b", low)
    ):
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
        place = max(chunks, key=len)
        words = place.split()
        for n in (2, 1):  # a known city at the end ("Sector 150 Noida") is shown apart from the locality
            tail = " ".join(words[-n:]).lower()
            city = next((c for c in CITY_POINTS if c.lower() == tail), None)
            if city and len(words) > n:
                d.city, place = city.title(), " ".join(words[:-n])
                break
            if city:
                d.city = city.title()
                break
        d.place = place[:80]
    d.role_label = d.role_label or label_for(d.role, d.role_detail)
    return d
