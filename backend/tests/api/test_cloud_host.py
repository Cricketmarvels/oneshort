"""Running on a host with no disk and no background loop (Vercel): images live in the database, the scheduler
runs from a timer call, the API also answers page requests, and the caller's address comes from the platform."""

import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from starlette.requests import Request

from app.core.config import Settings
from app.core.container import build_container
from app.core.middleware import client_ip
from app.infrastructure.integrations.storage import MEDIA_COLLECTION, load_media, normalize_media_key
from app.main import create_app
from app.modules.joinlinks.card import SquadRow, render
from app.modules.joinlinks.schemas import JoinPreviewOut
from tests.api.test_competition import SECTOR_18, player
from tests.api.test_media import _jpeg_with_gps, _upload

API = "/api/v1"
SECRET = "timer-secret-for-tests-0123456789"  # noqa: S105 - test value
INDEX = '<!doctype html><html><head><title>OneShort</title></head><body><div id="root"></div></body></html>'


@pytest.fixture(scope="module")
async def cloud(
    settings: Settings, client: httpx.AsyncClient, tmp_path_factory: pytest.TempPathFactory
) -> AsyncIterator[tuple[httpx.AsyncClient, Settings]]:
    # `client` first: the main app's start-up has created the indexes this second app relies on
    web = tmp_path_factory.mktemp("web")
    (web / "index.html").write_text(INDEX)
    s = settings.model_copy(
        update={
            "storage_provider": "mongo",
            "cron_secret": SECRET,
            "trust_forwarded_for": True,
            "web_index_dir": str(web),
            "app_base_url": "https://oneshort.example",
            "local_upload_dir": str(tmp_path_factory.mktemp("unused-uploads")),
        }
    )
    application = create_app(s, build_container(s))
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=application), base_url="http://test") as c:
        yield c, s


async def test_images_are_kept_in_the_database(cloud: tuple[httpx.AsyncClient, Settings]) -> None:
    c, s = cloud
    u = await player(c, "Cloud Photo", "batsman", SECTOR_18)
    link = await _upload(c, u.h, _jpeg_with_gps((600, 600)), "profile")
    key = normalize_media_key(link, s)
    assert key and key.startswith("/uploads/profile/")
    assert not await asyncio.to_thread(lambda: any(Path(s.local_upload_dir).rglob("*.jpg")))  # not on disk

    got = await c.get(link)
    assert got.status_code == 200 and got.headers["content-type"] == "image/jpeg"
    assert "private" in got.headers["cache-control"]
    path, qs = link.split("?")
    assert (await c.get(f"{path}?e=1&s={'0' * 32}")).status_code == 404  # unsigned or forged: same 404
    assert (await c.get(f"{API}/media/profile/{'a' * 32}.jpg?{qs}")).status_code == 404

    mongo = c._transport.app.state.container.mongo  # type: ignore[attr-defined]  # noqa: SLF001
    assert await mongo[MEDIA_COLLECTION].count_documents({"_id": key}) == 1
    photos = await load_media(mongo, [key, "/uploads/profile/../../etc/passwd", "https://elsewhere/x.jpg"])
    assert list(photos) == [key] and photos[key] == got.content

    # the share picture draws the stored photo (and falls back to initials for a key with no bytes)
    start = datetime.now(UTC) + timedelta(days=2)
    preview = JoinPreviewOut(
        team_name="Cloud XI",
        captain_name="Cap",
        match_title="T20 match",
        start_at=start,
        end_at=start + timedelta(hours=3),
        timezone="Asia/Kolkata",
        area="Sector 18",
        city="Noida",
        format="T20",
        capacity=11,
        confirmed=2,
        spots_left=9,
        status="open",
        match_id="m",
    )
    squad = [SquadRow("Cloud Photo", True, "batsman", key), SquadRow("No Photo", False, "bowler", "/uploads/x/y.jpg")]
    with_photo = render(preview, squad, "list", photos)
    without = render(preview, squad, "list", {})
    assert with_photo[:8] == b"\x89PNG\r\n\x1a\n" and with_photo != without


async def test_timer_call_needs_the_secret(
    cloud: tuple[httpx.AsyncClient, Settings], client: httpx.AsyncClient
) -> None:
    c, _ = cloud
    url = f"{API}/internal/cron/tick"
    assert (await c.get(url)).status_code == 404
    assert (await c.get(url, headers={"Authorization": "Bearer wrong"})).status_code == 404
    assert (await c.get(url, headers={"Authorization": SECRET})).status_code == 404  # must be a bearer token
    ok = await c.get(url, headers={"Authorization": f"Bearer {SECRET}"})
    assert ok.status_code == 200 and ok.json() == {"status": "ok"}
    # no secret configured (the default): the route does not exist, whatever is sent
    assert (await client.get(url, headers={"Authorization": "Bearer "})).status_code == 404
    assert (await client.get(url, headers={"Authorization": "Bearer None"})).status_code == 404


async def test_pages_carry_link_preview_tags(
    cloud: tuple[httpx.AsyncClient, Settings], client: httpx.AsyncClient
) -> None:
    c, _ = cloud
    home = await c.get("/")
    assert home.status_code == 200 and home.headers["content-type"].startswith("text/html")
    assert home.headers["content-security-policy"] == "frame-ancestors 'none'"  # not the API's default-src 'none'
    assert '<meta property="og:title" content="OneShort">' in home.text and home.text.count("<title>") == 1
    assert 'content="https://oneshort.example/og/oneshort-card.png"' in home.text
    deep = await c.get("/match/123/players")
    assert deep.status_code == 200 and 'content="https://oneshort.example/match/123/players"' in deep.text

    bad = await c.get("/join/NoSuchCode1")
    assert bad.status_code == 200 and "This OneShort invite has expired" in bad.text
    odd = await c.get('/join/"><script>alert(1)</script>')
    assert "<script>alert(1)" not in odd.text

    gone = await c.get("/map/NoSuchCode1", follow_redirects=False)
    assert gone.status_code == 302 and gone.headers["location"] == "/join/NoSuchCode1"

    # missing files and API routes stay real 404s instead of turning into the app page
    assert (await c.get("/assets/index-missing.js")).status_code == 404
    assert (await c.get("/sw.js")).status_code == 404
    assert "og:title" in (await c.get("/index.html")).text  # the offline cache asks for the page by file name
    missing = await c.get(f"{API}/no-such-route")
    assert missing.status_code == 404 and missing.headers["content-type"].startswith("application/json")
    assert (await c.get(f"{API}/health/none")).status_code == 404
    assert (await c.get("/health/live")).json() == {"status": "ok"}
    # the ordinary app (pages served elsewhere) has no page routes
    assert (await client.get("/")).status_code == 404


def _request(headers: dict[str, str]) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": ("10.0.0.9", 1234)})


def test_caller_address_is_taken_from_the_platform_only_when_trusted(settings: Settings) -> None:
    spoof = _request({"X-Forwarded-For": "203.0.113.7, 10.0.0.1"})
    assert client_ip(spoof, settings) == "10.0.0.9"  # default: a header anyone can send is ignored
    trusted = settings.model_copy(update={"trust_forwarded_for": True})
    assert client_ip(spoof, trusted) == "203.0.113.7"
    assert client_ip(_request({}), trusted) == "10.0.0.9"
