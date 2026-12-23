"""The picture that sits above a shared squad link: team, match, when, where, and how many spots are left.

Drawn with Pillow in the app's bronze-paper style. Two shapes:
- "wide", 1200x630, the size WhatsApp, iMessage and Slack use for a large link preview: the squad as a grid of faces;
- "list", a tall picture for sending as an image: one row per player with photo, name and role, like the squad list.
It shows the area, never the exact ground. The squad (names and photos) is drawn only while the link is live, so
switching a link off also takes the squad out of its picture.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFont, ImageOps

from app.common.types import ensure_utc
from app.modules.joinlinks.schemas import JoinPreviewOut

ROLE = {"batsman": "Batter", "bowler": "Bowler", "all_rounder": "All-rounder", "wicketkeeper": "Wicketkeeper"}


@dataclass(frozen=True)
class SquadRow:
    name: str
    captain: bool = False
    role: str | None = None
    photo_key: str | None = None  # "/uploads/<folder>/<file>" that OneShort stored; anything else draws initials


W, H = 1200, 630
# The .ttf files are Cormorant Garamond (OFL) with the digits remapped to lining figures.
FONTS = Path(__file__).resolve().parents[2] / "assets" / "fonts"
BG, SURFACE, INK, INK2, LINE = "#f1efea", "#fffefb", "#2a2926", "#5c5852", "#d5d1c8"
ACCENT_SOFT = "#efe9df"
ACCENT, ACCENT_DEEP, DOT, DOT_SOFT, OK, OK_SOFT = "#7e6a50", "#5e4f3b", "#b8613c", "#f6e8e0", "#4f6b4a", "#e6eee3"


@lru_cache(maxsize=32)
def _font(weight: int, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / f"CormorantGaramond-{weight}.ttf"), size)


def _fit(
    d: ImageDraw.ImageDraw, text: str, weight: int, size: int, width: int, lines: int, floor: int
) -> tuple[list[str], ImageFont.FreeTypeFont]:
    """Wrap to at most `lines` lines, stepping the size down to `floor`; the last line is cut with an ellipsis."""
    words = text.split()
    while True:
        f = _font(weight, size)
        out: list[str] = []
        for w in words:
            if out and d.textlength(f"{out[-1]} {w}", font=f) <= width:
                out[-1] = f"{out[-1]} {w}"
            else:
                out.append(w)
        if (len(out) <= lines and all(d.textlength(x, font=f) <= width for x in out)) or size <= floor:
            break
        size -= 4
    if len(out) > lines:
        out = [*out[: lines - 1], " ".join(out[lines - 1 :])]
    for i, x in enumerate(out):
        while d.textlength(x, font=f) > width and len(x) > 1:
            x = x[:-2].rstrip() + "…"
        out[i] = x
    return out, f


def _spaced(
    d: ImageDraw.ImageDraw, xy: tuple[float, float], text: str, font: ImageFont.FreeTypeFont, fill: str, gap: float
) -> float:
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=font, fill=fill)
        x += d.textlength(ch, font=font) + gap
    return x


#: Where squad photos come from: the upload folder on disk, or bytes already read from the database by key.
Photos = str | Mapping[str, bytes] | None


def _photo(key: str | None, upload_dir: str | None) -> Path | None:
    if not key or not upload_dir or not key.startswith("/uploads/"):
        return None
    root = Path(upload_dir).resolve()
    path = (root / key.removeprefix("/uploads/")).resolve()
    return path if root in path.parents and path.is_file() else None


def _avatar(row: SquadRow, size: int, upload_dir: Photos) -> Image.Image:
    """A round photo, or the player's initials on a soft disc. Drawn at 3x and scaled down for clean edges."""
    big = size * 3
    face: Image.Image | None = None
    source: Path | BytesIO | None
    if isinstance(upload_dir, Mapping):  # photos already read from the database
        raw = upload_dir.get(row.photo_key or "")
        source = BytesIO(raw) if raw else None
    else:
        source = _photo(row.photo_key, upload_dir)
    if source is not None:
        try:
            with Image.open(source) as src:
                face = ImageOps.fit(ImageOps.exif_transpose(src).convert("RGB"), (big, big), Image.Resampling.LANCZOS)
        except (OSError, ValueError):
            face = None
    if face is None:
        face = Image.new("RGB", (big, big), ACCENT_SOFT)
        initials = "".join(w[0].upper() for w in row.name.split()[:2] if w[0].isascii()) or "?"
        ImageDraw.Draw(face).text((big / 2, big / 2), initials, font=_font(600, int(big * 0.4)), fill=ACCENT_DEEP,
                                  anchor="mm")  # fmt: skip
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big - 1, big - 1), fill=255)
    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    out.paste(face, (0, 0), mask)
    return out.resize((size, size), Image.Resampling.LANCZOS)


def _cut(d: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, width: float) -> str:
    while d.textlength(text, font=font) > width and len(text) > 1:
        text = text[:-2].rstrip() + "…"
    return text


def _when_where(p: JoinPreviewOut) -> str:
    start = ensure_utc(p.start_at).astimezone(ZoneInfo(p.timezone or "Asia/Kolkata"))
    when = f"{start.strftime('%a')} {start.day} {start.strftime('%b')}, {start.strftime('%I:%M %p').lstrip('0')}"
    place = ", ".join(x for x in (p.area, p.city) if x)
    return f"{when}  ·  {place}" if place else when


def _badge(p: JoinPreviewOut) -> tuple[str, str, str]:
    if p.status == "open" and p.spots_left > 0:
        return f"{p.spots_left} spot{'' if p.spots_left == 1 else 's'} left · tap to join", "#ffffff", DOT
    if p.status in ("open", "full"):
        return "Squad full", OK, OK_SOFT
    return "Link closed", INK2, BG


def _brand(d: ImageDraw.ImageDraw, p: JoinPreviewOut, left: int, right: int, y: int, kind_too: bool = True) -> None:
    d.ellipse((left, y + 11, left + 18, y + 29), fill=DOT)  # the eleventh dot
    _spaced(d, (left + 32, y), "ONESHORT", _font(700, 30), ACCENT_DEEP, 5)
    if not kind_too:
        return
    kind = "PRACTICE" if p.format == "OTHER" else f"{p.format} MATCH" if p.format else "MATCH"
    kf = _font(600, 26)
    kw = sum(d.textlength(c, font=kf) + 4 for c in kind)
    _spaced(d, (right - kw, y + 4), kind, kf, INK2, 4)


def _pill(d: ImageDraw.ImageDraw, p: JoinPreviewOut, right: int, top: int) -> None:
    label, fg, bg = _badge(p)
    cf = _font(700, 34)
    cw = d.textlength(label, font=cf)
    d.rounded_rectangle((right - cw - 64, top, right, top + 72), radius=36, fill=bg)
    d.text((right - cw - 32, top + 36), label, font=cf, fill=fg, anchor="lm")


def render(
    p: JoinPreviewOut, squad: list[SquadRow] | None = None, layout: str = "wide", upload_dir: Photos = None
) -> bytes:
    squad = (squad or []) if p.status in ("open", "full") else []
    img = _list(p, squad, upload_dir) if layout == "list" and squad else _wide(p, squad, upload_dir)
    buf = BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def _wide(p: JoinPreviewOut, squad: list[SquadRow], upload_dir: Photos) -> Image.Image:
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((36, 36, W - 36, H - 36), radius=40, fill=SURFACE, outline=LINE, width=2)
    left, right = 96, W - 96
    faces = bool(squad)
    _brand(d, p, left, right, 76, kind_too=not faces)

    team, tf = _fit(d, p.team_name.upper(), 600, 28 if faces else 30, right - left, 1, 22)
    _spaced(d, (left, 140 if faces else 176), team[0], tf, ACCENT, 3)
    if faces:
        title, hf = _fit(d, p.match_title, 600, 58, right - left, 1, 46)
        y = 176
    else:
        title, hf = _fit(d, p.match_title, 600, 84, right - left, 1, 72)
        if title[0].endswith("…"):
            title, hf = _fit(d, p.match_title, 600, 64, right - left, 2, 52)
        y = 222
    for line in title:
        d.text((left, y), line, font=hf, fill=INK)
        y += int(hf.size * 1.08)
    meta, mf = _fit(
        d, f"{_when_where(p)}  ·  {p.confirmed} of {p.capacity} in" if faces else _when_where(p), 500,
        34 if faces else 42, right - left, 1, 28,
    )  # fmt: skip
    d.text((left, y + (4 if faces else 14)), meta[0], font=mf, fill=INK2)

    base = H - 150
    if faces:
        # one cell per place in the squad: a face and first name when taken, an open ring when free
        n = min(max(p.capacity, len(squad)), 16)
        rows = 1 if n <= 8 else 2
        cols = -(-n // rows)
        top, bottom = 304, H - 62
        cell_w, cell_h = (right - left) / cols, (bottom - top) / rows
        size = int(min(cell_w - 28, cell_h - 44, 150))
        nf = _font(600, 26 if rows == 2 else 30)
        more = len(squad) - n if len(squad) > n else 0
        for i in range(n):
            cx = left + cell_w * (i % cols) + cell_w / 2
            cy = top + cell_h * (i // cols)
            x0, y0 = int(cx - size / 2), int(cy)
            if more and i == n - 1:
                d.ellipse((x0, y0, x0 + size, y0 + size), fill=ACCENT_SOFT)
                d.text((cx, y0 + size / 2), f"+{more + 1}", font=_font(700, int(size * 0.36)), fill=ACCENT_DEEP,
                       anchor="mm")  # fmt: skip
            elif i < len(squad):
                face = _avatar(squad[i], size, upload_dir)
                img.paste(face, (x0, y0), face)
                first = squad[i].name.split()[0] if squad[i].name.split() else "Player"
                label = _cut(d, first + (" (C)" if squad[i].captain else ""), nf, cell_w - 8)
                d.text((cx, y0 + size + 4), label, font=nf, fill=INK, anchor="ma")
            else:
                d.ellipse((x0 + 2, y0 + 2, x0 + size - 2, y0 + size - 2), outline=DOT, width=3)
                d.text((cx, y0 + size + 4), "open", font=nf, fill=DOT, anchor="ma")
        _pill(d, p, right, 58)  # up beside the brand, so the faces get the room
    else:
        d.line((left, base - 36, right, base - 36), fill=LINE, width=2)
        n, r, gap = min(p.capacity, 16), 15, 14
        x = left
        for i in range(n):
            box = (x, base + 12, x + 2 * r, base + 12 + 2 * r)
            if i < min(p.confirmed, n):
                d.ellipse(box, fill=ACCENT)
            else:
                d.ellipse(box, outline=DOT, width=3)
            x += 2 * r + gap
        d.text((left, base + 56), f"{p.confirmed} of {p.capacity} in", font=_font(500, 30), fill=INK2)
        _pill(d, p, right, base + 4)
    return img


def _list(p: JoinPreviewOut, squad: list[SquadRow], upload_dir: Photos) -> Image.Image:
    """Tall picture: the match on top, then the squad one row each (two columns once it passes 12)."""
    width, left = 1080, 84
    right = width - left
    two = len(squad) > 12
    per_col = -(-len(squad) // 2) if two else len(squad)
    row_h, head_h, foot_h = 124, 400, 190
    height = head_h + per_col * row_h + foot_h
    img = Image.new("RGB", (width, height), BG)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((30, 30, width - 30, height - 30), radius=44, fill=SURFACE, outline=LINE, width=2)
    _brand(d, p, left, right, 76)
    team, tf = _fit(d, p.team_name.upper(), 600, 30, right - left, 1, 22)
    _spaced(d, (left, 146), team[0], tf, ACCENT, 3)
    title, hf = _fit(d, p.match_title, 600, 60, right - left, 2, 46)
    y = 186
    for line in title:
        d.text((left, y), line, font=hf, fill=INK)
        y += int(hf.size * 1.08)
    meta, mf = _fit(d, _when_where(p), 500, 36, right - left, 1, 28)
    d.text((left, y + 6), meta[0], font=mf, fill=INK2)
    d.line((left, head_h - 26, right, head_h - 26), fill=LINE, width=2)

    col_w = (right - left) / (2 if two else 1)
    size = 88
    nf, rf = _font(600, 40 if not two else 34), _font(500, 28 if not two else 26)
    for i, row in enumerate(squad):
        x = int(left + col_w * (i // per_col))
        top = head_h + (i % per_col) * row_h
        face = _avatar(row, size, upload_dir)
        img.paste(face, (x, top + 4), face)
        tx, room = x + size + 28, col_w - size - 44
        d.text((tx, top + 6), _cut(d, row.name + (" (C)" if row.captain else ""), nf, room), font=nf, fill=INK)
        if row.role in ROLE:
            d.text((tx, top + 54), ROLE[row.role], font=rf, fill="#8a857d")
    base = height - foot_h
    d.line((left, base + 4, right, base + 4), fill=LINE, width=2)
    d.text((left, base + 86), f"{p.confirmed} of {p.capacity} in", font=_font(600, 36), fill=INK2, anchor="lm")
    _pill(d, p, right, base + 50)
    return img
