"""Add my WhatsApp number: a signed-in player proves a mobile number with a texted code before it is saved, and
only then do WhatsApp updates (squad confirmed, match reminder) go to it."""

from collections.abc import Iterator
from datetime import timedelta

import httpx
import pytest
from bson import ObjectId

from app.common.enums import NotificationType
from app.common.types import utcnow
from app.core.container import Container
from app.modules.auth.phone_confirm import phone_channel
from app.modules.matches.scheduler import run_once
from tests.api.test_accounts import form
from tests.api.test_whatsapp_channel import FakeWhatsApp
from tests.conftest import KORAMANGALA, make_match, make_player, make_team, register, unique_mobile

API = "/api/v1"


@pytest.fixture
def test_mode(container: Container, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(container.settings, "phone_confirm_test_mode", True)
    yield


async def email_user(client: httpx.AsyncClient) -> dict[str, str]:
    r = await client.post(f"{API}/auth/register/email", json=form())
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["user"]["mobile_number"] is None
    return {"Authorization": f"Bearer {d['access_token']}", "id": d["user"]["id"]}


async def start(client: httpx.AsyncClient, h: dict[str, str], mobile: str) -> httpx.Response:
    return await client.post(f"{API}/auth/phone/start", headers=h, json={"mobile_number": mobile})


async def test_off_until_a_sender_or_test_mode_exists(client: httpx.AsyncClient, container: Container) -> None:
    h = await email_user(client)
    assert (await client.get(f"{API}/auth/options")).json()["data"]["phone_confirm"] is None
    r = await start(client, h, unique_mobile())
    assert r.status_code == 422 and r.json()["error"]["code"] == "PHONE_CONFIRM_UNAVAILABLE"
    assert (await client.post(f"{API}/auth/phone/start", json={"mobile_number": unique_mobile()})).status_code == 401


async def test_production_never_shows_a_code(container: Container, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(container.settings, "phone_confirm_test_mode", True)
    assert phone_channel(container) == "test"
    monkeypatch.setattr(container.settings, "app_env", "production")
    assert phone_channel(container) is None


async def test_number_is_saved_only_after_the_code(
    client: httpx.AsyncClient, container: Container, test_mode: None
) -> None:
    h, other = await email_user(client), await email_user(client)
    mobile = unique_mobile()
    assert (await client.get(f"{API}/auth/options")).json()["data"]["phone_confirm"] == "test"
    r = await start(client, h, mobile)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["channel"] == "test" and d["number_last4"] == mobile[-4:] and len(d["dev_otp"]) == 6
    me = (await client.get(f"{API}/users/me", headers=h)).json()["data"]
    assert me["mobile_number"] is None and me["phone_verified"] is False  # nothing saved yet

    wrong = "000000" if d["dev_otp"] != "000000" else "111111"
    bad = await client.post(f"{API}/auth/phone/confirm", headers=h, json={"code": wrong})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "OTP_INVALID"
    # someone else holding the right code cannot use it: the code belongs to the account that asked
    stolen = await client.post(f"{API}/auth/phone/confirm", headers=other, json={"code": d["dev_otp"]})
    assert stolen.status_code == 422 and stolen.json()["error"]["code"] == "OTP_EXPIRED"

    ok = await client.post(f"{API}/auth/phone/confirm", headers=h, json={"code": d["dev_otp"]})
    assert ok.status_code == 200, ok.text
    u = ok.json()["data"]
    assert u["mobile_number"] == mobile and u["phone_verified"] is True
    again = await client.post(f"{API}/auth/phone/confirm", headers=h, json={"code": d["dev_otp"]})
    assert again.status_code == 422  # single use
    dup = await start(client, h, mobile)
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "PHONE_ALREADY_VERIFIED"

    # the confirmed number now gets WhatsApp for "you're in the squad" and the match reminder
    fake, original = FakeWhatsApp(), container.whatsapp
    container.whatsapp = fake  # type: ignore[assignment]
    try:
        for t in (NotificationType.MATCH_CONFIRMED, NotificationType.MATCH_REMINDER):
            await container.notifications.notify([ObjectId(h["id"]), ObjectId(other["id"])], t, "Title", "Body")
        assert [s[0] for s in fake.sent] == [mobile, mobile]  # the account with no number gets none
    finally:
        container.whatsapp = original


async def test_taken_number_is_refused_only_after_the_code(client: httpx.AsyncClient, test_mode: None) -> None:
    owner = await register(client, "Number Owner")  # proved this number at sign-up
    h = await email_user(client)
    r = await start(client, h, owner.mobile)
    assert r.status_code == 200  # same reply as for a free number
    c = await client.post(f"{API}/auth/phone/confirm", headers=h, json={"code": r.json()["data"]["dev_otp"]})
    assert c.status_code == 409 and c.json()["error"]["code"] == "PHONE_TAKEN"
    assert (await client.get(f"{API}/users/me", headers=h)).json()["data"]["mobile_number"] is None
    assert (await client.get(f"{API}/users/me", headers=owner.h)).json()["data"]["mobile_number"] == owner.mobile


async def test_typed_but_unproven_number_moves_to_whoever_proves_it(
    client: httpx.AsyncClient, container: Container, test_mode: None
) -> None:
    typed, h = await email_user(client), await email_user(client)
    mobile = unique_mobile()
    users = container.mongo["users"]
    await users.update_one({"_id": ObjectId(typed["id"])}, {"$set": {"mobile_number": mobile, "verified_via": "email"}})
    r = await start(client, h, mobile)
    c = await client.post(f"{API}/auth/phone/confirm", headers=h, json={"code": r.json()["data"]["dev_otp"]})
    assert c.status_code == 200 and c.json()["data"]["mobile_number"] == mobile
    assert (await users.find_one({"_id": ObjectId(typed["id"])}))["mobile_number"] is None


async def test_one_account_cannot_text_many_numbers(
    client: httpx.AsyncClient, container: Container, test_mode: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(container.settings, "otp_max_sends_per_hour", 2)
    h = await email_user(client)
    assert (await start(client, h, unique_mobile())).status_code == 200
    assert (await start(client, h, unique_mobile())).status_code == 200
    r = await start(client, h, unique_mobile())
    assert r.status_code == 429 and r.json()["error"]["code"] == "OTP_RATE_LIMITED"


async def test_reminder_says_when_and_where(client: httpx.AsyncClient, container: Container) -> None:
    captain = await make_player(client, "Remind Skip", "all_rounder", KORAMANGALA)
    team = await make_team(client, captain, "Remind XI")
    match = await make_match(client, captain, team, start=utcnow() + timedelta(hours=20), capacity=4)
    await container.mongo["matches"].update_one(
        {"_id": ObjectId(match["id"])}, {"$set": {"match_status": "recruiting"}}
    )  # a new match is a draft; reminders go out once it is open
    await run_once(container)
    notes = (await client.get(f"{API}/notifications", headers=captain.h)).json()["data"]
    mine = [x for x in notes if x["type"] == "match_reminder"]
    assert len(mine) == 1, notes
    n = mine[0]
    assert n["data"]["match_id"] == match["id"]
    assert n["title"].startswith("Match reminder: ") and (" AM at " in n["body"] or " PM at " in n["body"]), n
