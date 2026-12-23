"""Captain invite links: share in WhatsApp group → register (if new) → add myself to team + squad."""

import httpx
import pytest

from app.core.container import Container
from tests.api.test_competition import SECTOR_18, player, team
from tests.conftest import future, make_match

API = "/api/v1"


@pytest.fixture(autouse=True)
def _legacy_invite_signup(container: Container, monkeypatch: pytest.MonkeyPatch) -> None:
    """These tests cover existing invite-link accounts, so the (now off by default) sign-up is switched on."""
    monkeypatch.setattr(container, "settings", container.settings.model_copy(update={"invite_register_enabled": True}))


async def test_invite_link_register_join_and_revoke(client: httpx.AsyncClient) -> None:
    cap = await player(client, "Captain IL", "all_rounder", SECTOR_18)
    tid = await team(client, cap, "Knights IL", SECTOR_18, [])
    match_id = (await make_match(client, cap, tid, start=future(3, 7), at=SECTOR_18, capacity=11))["id"]

    r = await client.post(f"{API}/matches/{match_id}/invite-link", headers=cap.h)
    assert r.status_code == 200, r.text
    link = r.json()["data"]
    code = link["code"]
    assert link["path"] == f"/join/{code}" and link["uses"] == 0
    assert "First come, first served" in link["message"]
    # the picture carries the match and the squad; the text is only the ground and the call to join
    assert link["message"] == "Tap to join the squad. First come, first served 👇"
    assert link["location"] and link["map_path"] == f"/map/{link['code']}"
    where = (await client.get(f"{API}/join/{link['code']}/map")).json()[
        "data"
    ]  # no sign-in: it is tapped from WhatsApp
    assert (
        where["url"].startswith("https://www.google.com/maps/search/?api=1&query=")
        and where["name"] == link["location"]
    )
    assert "In so far" not in link["message"] and "(C)" not in link["message"]
    again = (await client.post(f"{API}/matches/{match_id}/invite-link", headers=cap.h)).json()["data"]
    assert again["code"] == code  # reused, not regenerated

    prev = (await client.get(f"{API}/join/{code}")).json()["data"]  # public, no auth
    assert prev["team_name"] == "Knights IL" and prev["status"] == "open" and prev["spots_left"] >= 1
    assert "name" not in prev and "lat" not in str(prev)
    assert prev["viewer"] == "guest" and prev["match_id"] == match_id
    assert (await client.get(f"{API}/join/{code}", headers=cap.h)).json()["data"]["viewer"] == "captain"
    stale = {"Authorization": "Bearer not-a-real-token"}
    assert (await client.get(f"{API}/join/{code}", headers=stale)).json()["data"]["viewer"] == "guest"

    reg = await client.post(
        f"{API}/auth/invite-register",
        json={
            "code": code,
            "full_name": "Regular IL",
            "mobile_number": "+919811100077",
            "email": "regular.il@example.in",
            "password": "Str0ngPassw0rd!",
        },
    )
    assert reg.status_code == 201, reg.text
    tok = reg.json()["data"]
    h = {"Authorization": f"Bearer {tok['access_token']}"}
    me = (await client.get(f"{API}/users/me", headers=h)).json()["data"]
    assert me["full_name"] == "Regular IL"
    login = await client.post(
        f"{API}/auth/login", json={"email": "regular.il@example.in", "password": "Str0ngPassw0rd!"}
    )
    assert login.status_code == 200, login.text  # password login works before OTP verification
    dup = await client.post(
        f"{API}/auth/invite-register",
        json={
            "code": code,
            "full_name": "Xavier Dup",
            "mobile_number": "+919811100077",
            "email": "other.il@example.in",
            "password": "Str0ngPassw0rd!",
        },
    )
    assert dup.status_code == 422 and dup.json()["error"]["code"] == "ACCOUNT_EXISTS"

    # accept the agreement if required, create a player profile, then join
    cur = (await client.get(f"{API}/agreements/current")).json()["data"]["version"]
    await client.post(
        f"{API}/agreements/acceptance",
        headers=h,
        json={"version": cur, "accepted": True, "age_confirmed": True, "privacy_acknowledged": True},
    )
    assert (await client.put(f"{API}/players/me", headers=h, json={"primary_role": "bowler"})).status_code == 200
    assert (await client.get(f"{API}/join/{code}", headers=h)).json()["data"]["viewer"] == "not_in"
    j = await client.post(f"{API}/join/{code}", headers=h, json={})
    assert j.status_code == 200, j.text
    assert j.json()["data"]["status"] == "joined"
    assert (await client.post(f"{API}/join/{code}", headers=h, json={})).json()["data"]["status"] == "already_in"
    # Tapping the link again: the preview says so before any button is shown
    assert (await client.get(f"{API}/join/{code}", headers=h)).json()["data"]["viewer"] == "in_squad"

    roster = (await client.get(f"{API}/matches/{match_id}/roster", headers=cap.h)).json()["data"]
    assert any(e["player"]["full_name"] == "Regular IL" for e in roster["active"])
    members = (await client.get(f"{API}/teams/{tid}/members", headers=cap.h)).json()["data"]
    assert any(m["user"]["full_name"] == "Regular IL" and m["status"] == "active" for m in members)
    after = (await client.post(f"{API}/matches/{match_id}/invite-link", headers=cap.h)).json()["data"]
    assert after["uses"] == 1 and after["joined"] == ["Regular IL"]
    assert "Regular IL" not in after["message"]  # the squad is in the picture now, not the text

    assert (await client.delete(f"{API}/matches/{match_id}/invite-link", headers=cap.h)).status_code == 204
    assert (await client.get(f"{API}/join/{code}")).json()["data"]["status"] == "closed"
    assert (
        await client.get(f"{API}/join/{code}/map")
    ).status_code == 404  # a switched-off link stops giving the ground
    stranger = await player(client, "Late IL", "batsman", SECTOR_18)
    late = await client.post(f"{API}/join/{code}", headers=stranger.h, json={})
    assert late.status_code == 422 and late.json()["error"]["code"] == "INVITE_CLOSED"
    other = await player(client, "Nosy IL", "batsman", SECTOR_18)
    assert (await client.post(f"{API}/matches/{match_id}/invite-link", headers=other.h)).status_code in (403, 404)


async def test_link_picture_is_public_png_and_hides_nothing_new(client: httpx.AsyncClient) -> None:
    from io import BytesIO

    from PIL import Image

    cap = await player(client, "Captain PIC", "all_rounder", SECTOR_18)
    tid = await team(client, cap, "Picture XI", SECTOR_18, [])
    match_id = (await make_match(client, cap, tid, start=future(6, 7), at=SECTOR_18, capacity=11))["id"]
    code = (await client.post(f"{API}/matches/{match_id}/invite-link", headers=cap.h)).json()["data"]["code"]
    r = await client.get(f"{API}/join/{code}/card.png")  # no sign-in: chat apps fetch it for the link preview
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert "max-age" in r.headers["cache-control"]
    img = Image.open(BytesIO(r.content))
    assert img.size == (1200, 630) and len(r.content) < 300_000
    assert (await client.get(f"{API}/join/nosuchcode123/card.png")).status_code == 404
    tall = await client.get(f"{API}/join/{code}/card.png?layout=list")  # captain is in the squad, so there is a list
    assert tall.status_code == 200 and Image.open(BytesIO(tall.content)).size[0] == 1080
    assert Image.open(BytesIO(tall.content)).size[1] > 630
    assert (await client.get(f"{API}/join/{code}/card.png?layout=nope")).status_code == 422
    assert (await client.delete(f"{API}/matches/{match_id}/invite-link", headers=cap.h)).status_code == 204
    # a switched-off link behaves like its preview: still answers, and the picture says the link is closed
    off = (await client.get(f"{API}/join/{code}")).status_code
    assert (await client.get(f"{API}/join/{code}/card.png")).status_code == off


def test_picture_copes_with_long_and_odd_text() -> None:
    from datetime import UTC, datetime

    from app.modules.joinlinks.card import SquadRow, render
    from app.modules.joinlinks.schemas import JoinPreviewOut

    for title, cap_, conf, status in [
        ("W" * 200, 11, 0, "open"),
        ("Nets", 40, 40, "full"),
        ("क्रिकेट 🏏", 11, 3, "expired"),
    ]:
        p = JoinPreviewOut(
            team_name=title, captain_name="C", match_title=title, start_at=datetime(2026, 12, 19, 8, 30, tzinfo=UTC),
            end_at=datetime(2026, 12, 19, 12, tzinfo=UTC), timezone="Asia/Kolkata", area=None, city=None, format="T20",
            capacity=cap_, confirmed=conf, spots_left=cap_ - conf, status=status, match_id="x",
        )  # fmt: skip
        squad = [SquadRow(title, i == 0, "bowler", "/uploads/../../etc/passwd") for i in range(conf)]
        for layout in ("wide", "list"):
            assert render(p, squad, layout, "/nonexistent")[:4] == b"\x89PNG"
