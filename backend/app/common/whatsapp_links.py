"""wa.me deep links. OneShort never shows a number: it hands the captain a link that opens WhatsApp."""

import re
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

from app.common.types import ensure_utc


def wa_text(to_name: str, from_name: str, match: dict[str, Any], base_url: str) -> str:
    """Opening WhatsApp message with the full match details, so the chat makes sense on its own."""
    tz = ZoneInfo(match.get("timezone") or "Asia/Kolkata")
    lines = [f"Hi {to_name.split()[0]}, it's {from_name} from OneShort about this match:", match.get("title", "Match")]
    if match.get("start_at") and match.get("end_at"):
        start, end = ensure_utc(match["start_at"]).astimezone(tz), ensure_utc(match["end_at"]).astimezone(tz)
        lines.append(f"{start.strftime('%a %d %b, %I:%M %p')} to {end.strftime('%I:%M %p')}".replace(" 0", " "))
    venue = match.get("venue") or {}
    where = ", ".join(x for x in (venue.get("name"), venue.get("area"), venue.get("city")) if x)
    lines.append(where or "Venue to be confirmed")
    if match.get("format"):
        lines.append("Practice" if match["format"] == "OTHER" else str(match["format"]))
    fee = match.get("per_head_fee_paise", 0)
    if fee:
        lines.append(f"About Rs {fee // 100} per head")
    if match.get("_id"):
        lines.append(f"{base_url.rstrip('/')}/match/{match['_id']}")
    return "\n".join(lines)


def wa_link(mobile: str, text: str) -> str:
    return f"https://wa.me/{re.sub(r'[^0-9]', '', mobile)}?text={quote(text)}"
