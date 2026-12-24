"""The profile page read (GET /profiles/{id}): what a player and a captain show, who may see which match, and what
never leaves the server. Plus the cover photograph that sits behind the profile header."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
from bson import ObjectId
from PIL import Image

from app.common.types import utcnow
from app.core.container import Container
from app.infrastructure.integrations.storage import normalize_media_key
from app.modules.profiles.service import availability_label
from tests.api.test_career_rating import BAT
from tests.api.test_competition import SECTOR_18, player, team
from tests.api.test_media import _jpeg_with_gps, _upload
from tests.conftest import TestUser as User
from tests.conftest import add_slot, future, make_match, register

API = "/api/v1"


async def profile(client: httpx.AsyncClient, viewer: User, of: User) -> dict[str, Any]:
    r = await client.get(f"{API}/profiles/{of.id}", headers=viewer.h)
    assert r.status_code == 200, r.text
    return dict(r.json()["data"])


async def match_for(client: httpx.AsyncClient, cap: User, tid: str, **kw: Any) -> str:
    kw.setdefault("start", future(5, 7))
    return str((await make_match(client, cap, tid, at=SECTOR_18, **kw))["id"])


def walk(value: Any) -> list[tuple[str | None, Any]]:
    """Every (key, value) pair in a JSON tree, list items under their parent's key."""
    out: list[tuple[str | None, Any]] = []

    def go(key: str | None, v: Any) -> None:
        if isinstance(v, dict):
            for k, x in v.items():
                go(k, x)
        elif isinstance(v, list):
            for x in v:
                go(key, x)
        else:
            out.append((key, v))

    def keys(v: Any) -> None:
        if isinstance(v, dict):
            for k, x in v.items():
                out.append((k, None))
                keys(x)
        elif isinstance(v, list):
            for x in v:
                keys(x)

    go(None, value)
    keys(value)
    return out


# ------------------------------------------------------------------ own profile and completion
async def test_own_profile_has_completion_and_others_do_not(client: httpx.AsyncClient) -> None:
    me = await player(client, "Profile Owner", "batsman", SECTOR_18)
    other = await player(client, "Profile Viewer", "bowler", SECTOR_18)

    d = await profile(client, me, me)
    assert d["is_self"] is True and d["has_player"] is True and d["has_captain"] is False and d["captain"] is None
    assert d["user"]["full_name"] == "Profile Owner" and d["user"]["place"] == "Sector 18, Noida"
    assert d["user"]["profile_image"] is None and d["user"]["cover_image"] is None
    # role and the proven number are in place; photo, availability, CricHeroes and cover are not
    assert [m["key"] for m in d["completion"]["missing"]] == ["photo", "availability", "cricheroes", "cover"]
    assert d["completion"]["percent"] == 33
    by_key = {m["key"]: m for m in d["completion"]["missing"]}
    assert by_key["availability"] == {
        "key": "availability",
        "label": "Set your availability",
        "to": "/availability",
    }
    assert by_key["photo"]["to"] == "/profile" and by_key["cover"]["label"] == "Add a cover photograph"
    assert d["player"]["primary_role"] == "batsman" and d["player"]["viewer"]["can_invite"] is False
    assert d["player"]["rating"] == {
        "overall": None,
        "source": None,
        "verified_matches": 0,
        "captains": 0,
        "teammates": 0,
    }

    assert (await add_slot(client, me, future(2, 7))).status_code == 201
    r = await client.put(
        f"{API}/players/me/cricheroes",
        headers=me.h,
        json={"profile_url": "https://cricheroes.com/player-profile/1234567/profile-owner"},
    )
    assert r.status_code == 200, r.text
    d = await profile(client, me, me)
    assert [m["key"] for m in d["completion"]["missing"]] == ["photo", "cover"] and d["completion"]["percent"] == 67
    assert d["player"]["cricheroes_url"].startswith("https://cricheroes.com/player-profile/1234567")

    seen = await profile(client, other, me)
    assert seen["is_self"] is False and seen["completion"] is None
    assert seen["player"]["cricheroes_url"] == d["player"]["cricheroes_url"]

    # someone who has not made a player profile still has a page, with no player part
    bare = await register(client, "No Player Profile")
    d = await profile(client, other, bare)
    assert d["has_player"] is False and d["player"] is None and d["captain"] is None
    own = await profile(client, bare, bare)
    assert "role" in [m["key"] for m in own["completion"]["missing"]]


# ------------------------------------------------------------------ captain: teams, next match, viewer state
async def test_captain_part_match_numbers_and_viewer_states(client: httpx.AsyncClient, container: Container) -> None:
    cap = await player(client, "Skipper Cap", "batsman", SECTOR_18)
    member = await player(client, "Team Member", "bowler", SECTOR_18)
    outsider = await player(client, "Out Sider", "bowler", SECTOR_18)
    invitee = await player(client, "In Vitee", "wicketkeeper", SECTOR_18)
    tid = await team(client, cap, "Profile XI", SECTOR_18, [member])
    mid = await match_for(client, cap, tid, capacity=4, roles={"bowler": 2, "wicketkeeper": 1}, expenses=400000)

    # The match is not open to outside players: an outsider sees the team but not the match.
    d = await profile(client, outsider, cap)
    assert d["has_captain"] is True
    c = d["captain"]
    assert c["upcoming"] == [] and c["next_match"] is None and c["status"] == "not_recruiting"
    assert [(t["team_name"], t["role"], t["my_membership"], t["member_count"]) for t in c["teams"]] == [
        ("Profile XI", "captain", None, 2)
    ]
    assert c["record"] == {"organised": 1, "completed": 0, "won": 0, "lost": 0, "win_rate": None}  # counts only

    # A team member does see it, with the same numbers as the match page.
    c = (await profile(client, member, cap))["captain"]
    assert c["status"] == "recruiting" and c["teams"][0]["my_membership"] == "member"
    nxt = c["next_match"]
    assert nxt == c["upcoming"][0] and nxt["id"] == mid and nxt["team_id"] == tid and nxt["team_name"] == "Profile XI"
    page = (await client.get(f"{API}/matches/{mid}", headers=member.h)).json()["data"]
    assert (nxt["capacity"], nxt["confirmed"]) == (4, 1)
    assert (nxt["capacity"], nxt["confirmed"]) == (
        page["composition"]["capacity"],
        page["composition"]["confirmed_total"],
    )
    assert nxt["needs"] == [{"role": "bowler", "count": 2}, {"role": "wicketkeeper", "count": 1}]
    assert nxt["fee_per_player_paise"] == page["per_head_fee_paise"] == 100000
    assert nxt["format"] == "T20" and nxt["timezone"] == "Asia/Kolkata" and nxt["open_to_outside"] is False
    assert nxt["locality"] == "Koramangala" and nxt["ground"] is None  # not in the match yet: area only
    assert nxt["viewer_state"] == "can_request"

    # The captain manages it and sees the ground.
    own = (await profile(client, cap, cap))["captain"]
    assert own["next_match"]["viewer_state"] == "manager"
    assert own["next_match"]["ground"] == "Jyoti Nivas College Ground" and own["status"] == "recruiting"

    # Opened to outside players: the outsider can now see it and ask for a place.
    r = await client.put(f"{API}/matches/{mid}", headers=cap.h, json={"open_to_outside": True})
    assert r.status_code == 200, r.text
    c = (await profile(client, outsider, cap))["captain"]
    assert c["status"] == "recruiting" and c["next_match"]["viewer_state"] == "can_request"
    assert c["next_match"]["open_to_outside"] is True and c["next_match"]["ground"] is None

    r = await client.post(f"{API}/matches/{mid}/join-requests", headers=outsider.h, json={"proposed_role": "bowler"})
    assert r.status_code == 201, r.text
    ask = r.json()["data"]["id"]
    nxt = (await profile(client, outsider, cap))["captain"]["next_match"]
    assert nxt["viewer_state"] == "requested" and nxt["ground"] == "Jyoti Nivas College Ground"
    # asking twice is refused by the existing rule, which is why the page stops offering it
    r = await client.post(f"{API}/matches/{mid}/join-requests", headers=outsider.h, json={})
    assert r.status_code == 409

    assert (await client.post(f"{API}/invitations/{ask}/confirm", headers=cap.h)).status_code == 200
    nxt = (await profile(client, outsider, cap))["captain"]["next_match"]
    assert nxt["viewer_state"] == "in_squad" and (nxt["capacity"], nxt["confirmed"]) == (4, 2)
    assert nxt["needs"] == [{"role": "bowler", "count": 1}, {"role": "wicketkeeper", "count": 1}]

    # An invitation from the captain shows as "invited" to that player, and the captain "can invite" them.
    assert (await profile(client, cap, invitee))["player"]["viewer"]["can_invite"] is True
    assert (await profile(client, member, invitee))["player"]["viewer"]["can_invite"] is False  # runs no match
    assert (await add_slot(client, invitee, future(5, 6), hours=6)).status_code == 201
    r = await client.post(
        f"{API}/matches/{mid}/invitations", headers=cap.h, json={"invites": [{"player_id": invitee.id}]}
    )
    assert r.status_code == 201 and r.json()["data"][0]["ok"] is True, r.text
    assert (await profile(client, invitee, cap))["captain"]["next_match"]["viewer_state"] == "invited"

    # Full squad: nothing to ask for, and the captain is no longer looking.
    await container.mongo["matches"].update_one({"_id": ObjectId(mid)}, {"$set": {"confirmed_count": 4}})
    c = (await profile(client, member, cap))["captain"]
    assert c["next_match"]["viewer_state"] == "full" and c["status"] == "squad_complete"
    assert (await profile(client, cap, invitee))["player"]["viewer"]["can_invite"] is False  # no place left to offer


async def test_private_match_hidden_from_outsiders_everywhere(client: httpx.AsyncClient, container: Container) -> None:
    cap = await player(client, "Private Cap", "all_rounder", SECTOR_18)
    member = await player(client, "Private Member", "bowler", SECTOR_18)
    outsider = await player(client, "Private Outsider", "bowler", SECTOR_18)
    tid = await team(client, cap, "Closed Door CC", SECTOR_18, [member])
    await match_for(client, cap, tid, start=future(6, 7))
    open_id = await match_for(client, cap, tid, start=future(8, 7))
    assert (
        await client.put(f"{API}/matches/{open_id}", headers=cap.h, json={"open_to_outside": True})
    ).status_code == 200
    # one finished match with a result
    done = await match_for(client, cap, tid, start=future(3, 7))
    end = utcnow() - timedelta(hours=4)
    await container.mongo["matches"].update_one(
        {"_id": ObjectId(done)}, {"$set": {"start_at": end - timedelta(hours=3), "end_at": end}}
    )
    assert (
        await client.put(f"{API}/matches/{done}/result", headers=cap.h, json={"outcome": "tied"})
    ).status_code == 200

    seen = await profile(client, outsider, cap)
    assert [m["id"] for m in seen["captain"]["upcoming"]] == [open_id]  # the private one is left out
    assert seen["captain"]["next_match"]["id"] == open_id
    assert seen["captain"]["recent"] == [] and seen["player"]["recent_matches"] == []  # played matches stay private
    assert seen["captain"]["record"]["organised"] == 3 and seen["captain"]["record"]["completed"] == 1

    inside = await profile(client, member, cap)
    assert len(inside["captain"]["upcoming"]) == 2 and inside["captain"]["upcoming"][1]["id"] == open_id
    assert inside["captain"]["upcoming"][0]["start_at"] < inside["captain"]["upcoming"][1]["start_at"]
    recent = inside["captain"]["recent"]
    assert [(r["match_id"], r["result"], r["team_name"]) for r in recent] == [(done, "tie", "Closed Door CC")]
    assert recent[0]["opponent"] is None and recent[0]["margin"] is None
    assert [(r["match_id"], r["result"]) for r in inside["player"]["recent_matches"]] == [(done, "tie")]

    own = await profile(client, cap, cap)
    assert len(own["captain"]["upcoming"]) == 2 and own["player"]["recent_matches"][0]["match_id"] == done


async def test_co_captain_is_listed_with_the_teams_they_help_run(client: httpx.AsyncClient) -> None:
    cap = await player(client, "Head Captain", "batsman", SECTOR_18)
    vc = await player(client, "Vice Captain", "bowler", SECTOR_18)
    viewer = await player(client, "Curious Viewer", "bowler", SECTOR_18)
    tid = await team(client, cap, "Two Leaders XI", SECTOR_18, [vc])
    before = await profile(client, viewer, vc)
    assert before["has_captain"] is False and before["captain"] is None
    assert [(t["team_name"], t["member_role"]) for t in before["player"]["teams"]] == [("Two Leaders XI", "member")]

    r = await client.put(f"{API}/teams/{tid}/members/{vc.id}", headers=cap.h, json={"member_role": "admin"})
    assert r.status_code == 204, r.text
    mid = await match_for(client, cap, tid)
    d = await profile(client, viewer, vc)
    assert d["has_captain"] is True
    assert [(t["id"], t["role"]) for t in d["captain"]["teams"]] == [(tid, "co_captain")]
    assert d["player"]["teams"][0]["member_role"] == "admin"
    assert d["captain"]["record"]["organised"] == 0  # the head captain's matches are not the co-captain's record
    # the co-captain manages the team's match, so on the captain's page they are a manager
    assert (await profile(client, vc, cap))["captain"]["next_match"]["viewer_state"] == "manager"
    assert (await profile(client, cap, vc))["captain"]["next_match"]["id"] == mid
    head = await profile(client, viewer, cap)
    assert head["captain"]["teams"][0]["role"] == "captain" and head["player"]["teams"][0]["member_role"] == "captain"


# ------------------------------------------------------------------ availability
def test_availability_label_follows_the_calendar() -> None:
    now = datetime(2026, 12, 24, 12, 0, tzinfo=UTC)  # Thursday 17:30 in India
    tz = "Asia/Kolkata"
    assert availability_label(now - timedelta(hours=1), tz, now) == "Available today"
    assert availability_label(datetime(2026, 12, 24, 18, 0, tzinfo=UTC), tz, now) == "Available today"  # 23:30 IST
    assert availability_label(datetime(2026, 12, 24, 19, 0, tzinfo=UTC), tz, now) == "Available tomorrow"  # 00:30 IST
    assert availability_label(datetime(2026, 12, 27, 3, 0, tzinfo=UTC), tz, now) == "Available Sunday"
    assert availability_label(datetime(2026, 12, 30, 3, 0, tzinfo=UTC), tz, now) == "Available Wednesday"
    assert availability_label(datetime(2026, 12, 31, 3, 0, tzinfo=UTC), tz, now) == "Available 31 Dec"  # a week on
    assert availability_label(datetime(2027, 1, 3, 3, 0, tzinfo=UTC), tz, now) == "Available 3 Jan"
    assert availability_label(datetime(2026, 12, 25, 3, 0), "Not/AZone", now) == "Available tomorrow"  # naive = UTC


async def test_availability_shown_and_hidden_by_the_players_setting(client: httpx.AsyncClient) -> None:
    me = await player(client, "Avail Able", "batsman", SECTOR_18)
    other = await player(client, "Avail Viewer", "bowler", SECTOR_18)
    empty = (await profile(client, other, me))["player"]["availability"]
    assert empty == {"status": "unavailable", "label": "Currently unavailable", "next": None, "slots": []}

    first = future(2, 7)
    for days in (9, 2, 4):  # out of order on purpose
        assert (
            await add_slot(client, me, future(days, 7), max_travel_km=15, contribution="non_payee")
        ).status_code == 201
    assert (await add_slot(client, me, future(5, 7), status="unavailable")).status_code == 201
    a = (await profile(client, other, me))["player"]["availability"]
    assert a["status"] == "available" and a["label"] == availability_label(first, "Asia/Kolkata", utcnow())
    assert a["label"].startswith("Available ")
    assert len(a["slots"]) == 3 and a["slots"] == sorted(a["slots"], key=lambda s: s["start_at"])
    assert set(a["slots"][0]) == {"start_at", "end_at"}
    assert a["next"]["start_at"] == a["slots"][0]["start_at"] and a["next"]["timezone"] == "Asia/Kolkata"
    assert a["next"]["max_travel_km"] == 15 and a["next"]["contribution"] == "non_payee"
    assert set(a["next"]) == {"start_at", "end_at", "timezone", "location_label", "max_travel_km", "contribution"}

    # more than seven slots: only the next seven are sent
    for days in range(10, 16):
        assert (await add_slot(client, me, future(days, 7))).status_code == 201
    assert len((await profile(client, other, me))["player"]["availability"]["slots"]) == 7

    # the player makes their availability private: others get nothing, they still see their own
    r = await client.put(
        f"{API}/players/me", headers=me.h, json={"primary_role": "batsman", "availability_visibility": "private"}
    )
    assert r.status_code == 200, r.text
    assert (await profile(client, other, me))["player"]["availability"] == empty
    assert (await profile(client, me, me))["player"]["availability"]["status"] == "available"


# ------------------------------------------------------------------ rating and attendance
async def test_rating_source_self_assessed_and_verified(client: httpx.AsyncClient, container: Container) -> None:
    cap = await player(client, "Rating Captain", "bowler", SECTOR_18)
    me = await player(client, "Rated Batter", "batsman", SECTOR_18)
    await team(client, cap, "Rating Room XI", SECTOR_18, [me])
    assert (await profile(client, cap, me))["player"]["rating"]["source"] is None

    assert (await client.put(f"{API}/players/me/career", headers=me.h, json=BAT)).status_code == 200
    r = (await profile(client, cap, me))["player"]["rating"]
    card = (await client.get(f"{API}/ratings/players/{me.id}", headers=cap.h)).json()["data"]["card"]
    assert r["source"] == "self" and r["overall"] == card["overall"] and r["overall"] is not None
    assert (r["captains"], r["teammates"], r["verified_matches"]) == (0, 0, 0)

    assert (
        await client.put(f"{API}/ratings/players/{me.id}/vote", headers=cap.h, json={"batting": 8})
    ).status_code == 200
    r = (await profile(client, cap, me))["player"]["rating"]
    assert r["source"] == "assessed" and r["captains"] == 1

    await container.mongo["player_ratings"].insert_one(
        {"user_id": ObjectId(me.id), "matches": 4, "disc": {"bat": {"r": 1650.0, "rd": 110.0, "n": 4}}}
    )
    r = (await profile(client, cap, me))["player"]["rating"]
    assert r["source"] == "verified" and r["verified_matches"] == 4 and r["overall"] is not None


async def test_reliability_needs_three_marked_matches(client: httpx.AsyncClient, container: Container) -> None:
    me = await player(client, "Reliable Ravi", "batsman", SECTOR_18)
    other = await player(client, "Reliable Viewer", "bowler", SECTOR_18)

    async def mark(attendance: str) -> None:
        await container.mongo["match_rosters"].insert_one(
            {
                "match_id": ObjectId(),
                "player_id": ObjectId(me.id),
                "status": "confirmed",
                "is_active": True,
                "attendance": attendance,
            }
        )

    await mark("present")
    await mark("no_show")
    assert (await profile(client, other, me))["player"]["reliability"] is None  # two games say too little
    await mark("late")
    assert (await profile(client, other, me))["player"]["reliability"] == {"attended": 2, "marked": 3, "rate": 0.67}


async def test_win_rate_needs_three_decided_matches(client: httpx.AsyncClient, container: Container) -> None:
    cap = await player(client, "Record Captain", "batsman", SECTOR_18)
    tid = await team(client, cap, "Record Keepers", SECTOR_18, [])
    for i, outcome in enumerate(["won", "lost", "no_result", "won"]):
        mid = await match_for(client, cap, tid, start=future(3 + i, 7))
        end = utcnow() - timedelta(days=i, hours=4)
        await container.mongo["matches"].update_one(
            {"_id": ObjectId(mid)}, {"$set": {"start_at": end - timedelta(hours=3), "end_at": end}}
        )
        r = await client.put(f"{API}/matches/{mid}/result", headers=cap.h, json={"outcome": outcome})
        assert r.status_code == 200, r.text
        rec = (await profile(client, cap, cap))["captain"]["record"]
        if i < 3:
            assert rec["win_rate"] is None
    assert rec == {"organised": 4, "completed": 4, "won": 2, "lost": 1, "win_rate": 0.67}
    recent = (await profile(client, cap, cap))["captain"]["recent"]
    assert [r["result"] for r in recent] == ["won", "lost", "no_result", "won"]  # newest first


# ------------------------------------------------------------------ not found
async def test_blocked_deleted_and_unknown_profiles_are_not_found(
    client: httpx.AsyncClient, container: Container
) -> None:
    a = await player(client, "Block Alpha", "batsman", SECTOR_18)
    b = await player(client, "Block Beta", "bowler", SECTOR_18)
    assert (await client.get(f"{API}/profiles/{b.id}", headers=a.h)).status_code == 200
    assert (await client.get(f"{API}/profiles/{b.id}")).status_code == 401  # signed-in users only

    assert (await client.post(f"{API}/users/{b.id}/block", headers=a.h)).status_code == 204
    unknown = await client.get(f"{API}/profiles/{ObjectId()}", headers=a.h)
    for viewer, owner in ((a, b), (b, a)):  # hidden both ways, and indistinguishable from an unknown id
        r = await client.get(f"{API}/profiles/{owner.id}", headers=viewer.h)
        assert r.status_code == 404
        assert r.json()["error"]["code"] == unknown.json()["error"]["code"] == "NOT_FOUND"
        assert r.json()["error"]["message"] == unknown.json()["error"]["message"]
    assert (await client.get(f"{API}/profiles/{a.id}", headers=a.h)).status_code == 200  # your own is always there
    assert (await client.delete(f"{API}/users/{b.id}/block", headers=a.h)).status_code == 204
    assert (await client.get(f"{API}/profiles/{a.id}", headers=b.h)).status_code == 200

    assert unknown.status_code == 404
    assert (await client.get(f"{API}/profiles/not-an-id", headers=a.h)).status_code == 404

    # a deleted account has no profile, and keeps no cover photograph
    cover = await _upload(client, b.h, _jpeg_with_gps((900, 300)), "profile_cover")
    assert (await client.put(f"{API}/users/me", headers=b.h, json={"cover_image": cover})).status_code == 200
    r = await client.request("DELETE", f"{API}/users/me", headers=b.h, json={"confirm": "DELETE"})
    assert r.status_code == 204, r.text
    assert (await client.get(f"{API}/profiles/{b.id}", headers=a.h)).status_code == 404
    gone = await container.mongo["users"].find_one({"_id": ObjectId(b.id)})
    assert gone is not None and gone["cover_image"] is None and gone["profile_image"] is None


# ------------------------------------------------------------------ privacy
FORBIDDEN_KEYS = {
    "email",
    "mobile_number",
    "phone",
    "whatsapp",
    "date_of_birth",
    "lat",
    "lng",
    "location",
    "home_location",
    "coordinates",
    "fee_upi_id",
    "upi_id",
    "roles",
    "notification_prefs",
    "auth_providers",
    "account_status",
    "password_hash",
    "payment",
    "payments",
    "dues",
    "note",
}


async def test_profile_never_carries_private_details(client: httpx.AsyncClient, container: Container) -> None:
    cap = await player(client, "Private Person", "batsman", SECTOR_18)
    member = await player(client, "Private Mate", "bowler", SECTOR_18)
    tid = await team(client, cap, "Privacy First XI", SECTOR_18, [member])
    await match_for(client, cap, tid, capacity=6, roles={"bowler": 1})
    upi, dob = "privateperson@okaxis", "1990-05-17"
    assert (await client.put(f"{API}/users/me", headers=cap.h, json={"fee_upi_id": upi})).status_code == 200
    assert (
        await client.patch(f"{API}/users/me/profile", headers=cap.h, json={"date_of_birth": dob})
    ).status_code == 200
    r = await client.post(
        f"{API}/availability",
        headers=cap.h,
        json={
            "start_at": future(2, 7).isoformat(),
            "end_at": (future(2, 7) + timedelta(hours=3)).isoformat(),
            "location": {"lat": 28.6111, "lng": 77.2222},
            "location_label": "Near the stadium",
            "note": "call me on my other number",
        },
    )
    assert r.status_code == 201, r.text
    mine = (await client.get(f"{API}/users/me", headers=cap.h)).json()["data"]
    email, mobile = mine["email"], mine["mobile_number"]
    assert email and mobile and mine["date_of_birth"] == dob and mine["fee_upi_id"] == upi

    secrets = [email, email.split("@")[0], mobile, mobile.lstrip("+"), mobile[-10:], upi, dob, "other number"]
    for viewer in (member, cap):  # a teammate, and even the owner's own copy of this page
        d = await profile(client, viewer, cap)
        assert d["captain"]["next_match"] is not None and d["player"]["availability"]["status"] == "available"
        pairs = walk(d)
        assert not {k for k, _ in pairs} & FORBIDDEN_KEYS
        for _, v in pairs:
            if isinstance(v, str):
                assert not any(s in v for s in secrets), v
            if isinstance(v, float):  # no map point: not the home area, the slot or the ground
                assert all(abs(v - x) > 0.01 for x in (*SECTOR_18, 28.6111, 77.2222)), v
        assert set(d["user"]) == {"id", "full_name", "profile_image", "cover_image", "place", "member_since"}
    assert d["player"]["availability"]["next"]["location_label"] == "Near the stadium"  # a label, not a point


# ------------------------------------------------------------------ cover photograph
async def test_cover_photo_upload_set_clear_and_ownership(client: httpx.AsyncClient, container: Container) -> None:
    def key(url: str | None) -> str | None:
        return normalize_media_key(url, container.settings)

    me = await player(client, "Cover Owner", "batsman", SECTOR_18)
    other = await player(client, "Cover Other", "bowler", SECTOR_18)

    url = await _upload(client, me.h, _jpeg_with_gps(), "profile_cover")  # 3000 x 2000 with GPS and camera tags
    assert url.startswith(f"{API}/media/profile_cover/") and "?e=" in url and "&s=" in url
    stored_key = key(url)
    assert stored_key is not None and stored_key.startswith("/uploads/profile_cover/") and stored_key.endswith(".jpg")
    rel = stored_key.removeprefix("/uploads/")
    candidates = (Path("/tmp/cricket-test-uploads") / rel, Path(container.settings.local_upload_dir) / rel)
    with Image.open(next(p for p in candidates if p.exists())) as im:
        assert max(im.size) == 1800
        ex = im.getexif()
        assert not ex.get_ifd(0x8825) and not ex.get(0x010F)  # where and with what it was taken: gone
    r = await client.post(
        f"{API}/uploads/images",
        headers=me.h,
        files={"file": ("x.jpg", b"\xff\xd8\xff<html><script>alert(1)</script></html>", "image/jpeg")},
        data={"purpose": "profile_cover"},
    )
    assert r.status_code == 422  # same checks as every other upload
    r = await client.post(
        f"{API}/uploads/images",
        headers=me.h,
        files={"file": ("p.jpg", _jpeg_with_gps((40, 40)), "image/jpeg")},
        data={"purpose": "somebody_else"},
    )
    assert r.status_code == 422

    # only a OneShort upload is accepted
    for bad in ("https://evil.example/cover.jpg", "/uploads/profile_cover/../../etc/passwd", "javascript:alert(1)"):
        assert (await client.put(f"{API}/users/me", headers=me.h, json={"cover_image": bad})).status_code == 422
    r = await client.put(f"{API}/users/me", headers=me.h, json={"cover_image": url})
    assert r.status_code == 200, r.text
    assert key(r.json()["data"]["cover_image"]) == stored_key
    assert r.json()["data"]["cover_image"].startswith(f"{API}/media/profile_cover/")  # a signed link, never the key
    stored = await container.mongo["users"].find_one({"_id": ObjectId(me.id)})
    assert stored is not None and stored["cover_image"] == stored_key

    seen = (await profile(client, other, me))["user"]
    assert key(seen["cover_image"]) == stored_key and "&s=" in seen["cover_image"] and seen["profile_image"] is None
    assert (await client.get(seen["cover_image"])).status_code == 200  # the link really serves the picture
    own = await profile(client, me, me)
    assert "cover" not in [m["key"] for m in own["completion"]["missing"]]

    # another edit leaves the cover alone; nobody else's request can touch it
    assert (await client.put(f"{API}/users/me", headers=me.h, json={"city": "Noida"})).status_code == 200
    theirs = await _upload(client, other.h, _jpeg_with_gps((600, 200)), "profile_cover")
    assert (await client.put(f"{API}/users/me", headers=other.h, json={"cover_image": theirs})).status_code == 200
    r = await client.put(f"{API}/users/{me.id}", headers=other.h, json={"cover_image": theirs})
    assert r.status_code in (404, 405)  # there is no way to address someone else's account
    assert key((await profile(client, other, me))["user"]["cover_image"]) == stored_key
    assert key((await profile(client, me, other))["user"]["cover_image"]) == key(theirs)

    # null removes it, and the same goes for the profile photograph
    photo = await _upload(client, me.h, _jpeg_with_gps((500, 500)), "profile")
    assert (await client.put(f"{API}/users/me", headers=me.h, json={"profile_image": photo})).status_code == 200
    assert (await profile(client, other, me))["user"]["profile_image"] is not None
    r = await client.put(f"{API}/users/me", headers=me.h, json={"cover_image": None, "profile_image": None})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["cover_image"] is None and r.json()["data"]["profile_image"] is None
    seen = (await profile(client, other, me))["user"]
    assert seen["cover_image"] is None and seen["profile_image"] is None
    own = await profile(client, me, me)
    assert {"photo", "cover"} <= {m["key"] for m in own["completion"]["missing"]}


# ------------------------------------------------------------------ cost
async def test_database_reads_do_not_grow_with_teams_and_matches(
    client: httpx.AsyncClient, container: Container
) -> None:
    cap = await player(client, "Busy Captain", "batsman", SECTOR_18)
    viewer = await player(client, "Busy Viewer", "bowler", SECTOR_18)

    async def reads() -> int:
        counts = []
        for _ in range(3):  # the driver's own heartbeat can land inside one measurement; the lowest is the request
            before = (await container.mongo.client.admin.command("serverStatus"))["opcounters"]
            await profile(client, viewer, cap)
            after = (await container.mongo.client.admin.command("serverStatus"))["opcounters"]
            counts.append(sum(int(after[k]) - int(before[k]) for k in ("query", "command", "getmore")))
        return min(counts)

    async def season(name: str, days: int, upcoming: int) -> None:
        tid = await team(client, cap, name, SECTOR_18, [viewer])
        for i in range(upcoming):
            await match_for(client, cap, tid, start=future(days + i, 7), roles={"bowler": 1})
        done = await match_for(client, cap, tid, start=future(days + upcoming, 7))
        end = utcnow() - timedelta(days=days, hours=4)
        await container.mongo["matches"].update_one(
            {"_id": ObjectId(done)}, {"$set": {"start_at": end - timedelta(hours=3), "end_at": end}}
        )
        r = await client.put(f"{API}/matches/{done}/result", headers=cap.h, json={"outcome": "won"})
        assert r.status_code == 200, r.text

    await season("Busy One", 3, 1)
    small = await reads()
    await season("Busy Two", 10, 3)
    await season("Busy Three", 20, 3)
    d = await profile(client, viewer, cap)
    assert len(d["captain"]["teams"]) == 3 and len(d["captain"]["upcoming"]) == 5 and len(d["captain"]["recent"]) == 3
    assert await reads() == small  # one team and two matches cost the same as three teams and ten
    assert small <= 30
