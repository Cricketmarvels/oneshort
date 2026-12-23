"""The site's HTML pages, for hosts where the API also answers page requests (Vercel).

Static files (scripts, styles, icons) come from the host's CDN. This module answers what is left:
- ``/join/<code>``: the app page with the match's title, text and picture in its <meta> tags, because chat apps
  read those without running the app;
- ``/map/<code>``: a small page carrying the same picture that sends people on to the ground in Maps;
- every other page address: the app page with the default tags (the app's own router takes over in the browser).
On the owner's machine scripts/serve-web.mjs does the same job; keep the two in step.
"""

import html
import json
import re
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.common.types import ensure_utc
from app.core.config import Settings
from app.core.exceptions import AppError
from app.modules.joinlinks.service import JoinLinkService

DEFAULT = {
    "title": "OneShort",
    "description": "Your game, one tap away. Find cricket players, teams and grounds near you.",
}
EXPIRED = {"title": "This OneShort invite has expired", "description": "Ask your captain for a new link."}
CODE = r"[A-Za-z0-9_-]{4,40}"
_MAPS = re.compile(r"^https://www\.google\.com/maps/")
_PAGE_HEADERS = {
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    # The API's own default ("default-src 'none'") would stop the app loading; pages only forbid being framed.
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
}


def _when(start: datetime, tz: str) -> str:
    try:
        zone = ZoneInfo(tz or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("Asia/Kolkata")
    d = ensure_utc(start).astimezone(zone)
    hour = d.hour % 12 or 12
    return f"{d:%a}, {d.day} {d:%b}, {hour}:{d:%M} {'am' if d.hour < 12 else 'pm'}"


def meta_tags(m: dict[str, str], origin: str, path: str) -> str:
    image = f"{origin}{m.get('image') or '/og/oneshort-card.png'}"
    tags = [
        ("property", "og:type", "website"),
        ("property", "og:site_name", "OneShort"),
        ("property", "og:title", m["title"]),
        ("property", "og:description", m["description"]),
        ("property", "og:image", image),
        ("property", "og:image:width", "1200"),
        ("property", "og:image:height", "630"),
        ("property", "og:image:alt", m["title"] if m.get("image") else "OneShort"),
        ("property", "og:url", f"{origin}{path}"),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "description", m["description"]),
    ]
    out = "".join(f'<meta {k}="{n}" content="{html.escape(v, quote=True)}">' for k, n, v in tags)
    return out + f"<title>{html.escape(m['title'])}</title>"


def add_web_pages(app: FastAPI, settings: Settings) -> None:
    index_file = Path(settings.web_index_dir or "") / "index.html"
    if not index_file.is_absolute() and not index_file.is_file():  # relative to the backend folder, not the cwd
        index_file = Path(__file__).resolve().parent.parent / index_file
    index = index_file.read_text(encoding="utf-8")
    index = re.sub(r"<title>[^<]*</title>", "", index, count=1)
    origin = (settings.app_base_url or settings.web_base_url).rstrip("/")  # the public site address
    api = settings.api_prefix

    async def join_meta(code: str) -> dict[str, str] | None:
        try:
            d = await JoinLinkService(app.state.container).preview(code)
        except AppError as exc:
            return EXPIRED if exc.status_code in (404, 410) else None
        place = f" · {d.area}" if d.area else ""
        when = _when(d.start_at, d.timezone)
        spots = ""
        if d.status == "open":
            spots = (
                f" · {d.spots_left} spot{'' if d.spots_left == 1 else 's'} left"
                if d.spots_left > 0
                else " · Squad full"
            )
        return {
            # the ?v= changes when the squad does, so chat apps don't show a stale count
            "image": f"{api}/join/{code}/card.png?v={d.confirmed}-{d.capacity}-{d.status}",
            "title": f"{d.team_name}: {d.match_title}",
            "description": f"{when}{place}{spots}. Tap to add yourself to the squad on OneShort.",
        }

    def page(meta: dict[str, str], path: str) -> HTMLResponse:
        body = index.replace("</head>", f"{meta_tags(meta, origin, path)}</head>", 1)
        return HTMLResponse(body, headers=_PAGE_HEADERS)

    @app.get("/map/{code}", include_in_schema=False)
    async def map_page(code: str) -> Response:
        home = RedirectResponse(f"/join/{code}", status_code=302, headers={"Cache-Control": "no-store"})
        if not re.fullmatch(CODE, code):
            return RedirectResponse("/", status_code=302, headers={"Cache-Control": "no-store"})
        try:
            where = await JoinLinkService(app.state.container).map_link(code)
        except AppError:
            return home
        if not _MAPS.match(where.url):
            return home
        meta = {**(await join_meta(code) or DEFAULT), "description": f"📍 {where.name}"}
        url = html.escape(where.url, quote=True)
        body = (
            '<!doctype html><html lang="en"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            f"{meta_tags(meta, origin, f'/map/{code}')}"
            f'<meta http-equiv="refresh" content="0;url={url}"><meta name="robots" content="noindex"></head>'
            '<body style="font-family:Georgia,serif;padding:2rem;background:#f8f7f4;color:#2a2926">'
            f'<p>Opening the ground in Maps…</p><p><a href="{url}">{html.escape(where.name)}</a></p>'
            f"<script>location.replace({json.dumps(where.url).replace('<', '\\u003c')})</script></body></html>"
        )
        return HTMLResponse(
            body,
            headers={
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "no-referrer",
            },
        )

    @app.get("/join/{code}", include_in_schema=False)
    async def join_page(code: str) -> Response:
        meta = (await join_meta(code) if re.fullmatch(CODE, code) else None) or DEFAULT
        return page(meta, f"/join/{code}")

    @app.get("/{path:path}", include_in_schema=False)
    async def app_page(path: str, request: Request) -> Response:
        # A missing file or API route is a real 404, not the app page (which would hide broken links and be cached).
        if path == "index.html":  # the installed app's offline cache fetches the page under this name
            return page(DEFAULT, "/")
        first = path.split("/", 1)[0]
        if first in ("api", "assets", "uploads", "health", "docs", "redoc") or re.search(r"\.[A-Za-z0-9]{2,5}$", path):
            raise StarletteHTTPException(status_code=404, detail="Not Found")
        return page(DEFAULT, request.url.path)
