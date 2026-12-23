"""Confirm a number by sending OneShort a WhatsApp message: the code comes from the app, the number from Meta's
signed webhook. Nothing is texted to the player first."""

import hashlib
import hmac
import json
import re

import httpx
import pytest

from app.core.container import Container
from tests.conftest import register, unique_mobile

API = "/api/v1"
SECRET = "test-app-secret"


class _Sender:
    configured = True
    kinds: frozenset[str] = frozenset()

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []

    async def send(self, to_e164: str, body: str, params: list[str], kind: str = "invite") -> str:
        self.sent.append((to_e164, body, kind))
        return "sent"


@pytest.fixture
def meta(container: Container, monkeypatch: pytest.MonkeyPatch):  # type: ignore[no-untyped-def]
    s = container.settings
    monkeypatch.setattr(s, "whatsapp_provider", "meta")
    monkeypatch.setattr(s, "whatsapp_meta_app_secret", SECRET)
    monkeypatch.setattr(s, "whatsapp_meta_display_number", "919300000000")
    monkeypatch.setattr(s, "whatsapp_meta_otp_template", None)
    original, sender = container.whatsapp, _Sender()
    container.whatsapp = sender  # type: ignore[assignment]
    yield sender
    container.whatsapp = original


async def _inbound(client: httpx.AsyncClient, sender: str, text: str, *, secret: str = SECRET) -> httpx.Response:
    raw = json.dumps(
        {"entry": [{"changes": [{"value": {"messages": [{"from": sender, "type": "text", "text": {"body": text}}]}}]}]}
    ).encode()
    sig = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return await client.post(
        f"{API}/whatsapp/webhook", content=raw, headers={"x-hub-signature-256": sig, "content-type": "application/json"}
    )


async def _clear_number(container: Container, u) -> None:  # type: ignore[no-untyped-def]
    """Like a player who signed up by email: no number on the account yet."""
    await container.mongo["users"].update_one(
        {"mobile_number": u.mobile}, {"$set": {"mobile_number": None, "mobile_verified": False}}
    )


async def test_player_confirms_a_number_by_sending_the_code(
    client: httpx.AsyncClient, container: Container, meta: _Sender
) -> None:
    u = await register(client, "Message Confirm")
    await _clear_number(container, u)
    assert (await client.get(f"{API}/auth/options")).json()["data"]["phone_confirm"] == "message"
    assert (await client.post(f"{API}/auth/phone/message/start")).status_code == 401
    assert (await client.get(f"{API}/auth/phone/message/status", headers=u.h)).json()["data"]["state"] == "none"

    start = (await client.post(f"{API}/auth/phone/message/start", headers=u.h)).json()["data"]
    assert re.fullmatch(r"OS-[2-9A-HJ-NP-Z]{6}", start["code"])
    assert start["link"].startswith("https://wa.me/919300000000?text=") and start["code"] in start["link"]
    assert (await client.get(f"{API}/auth/phone/message/status", headers=u.h)).json()["data"]["state"] == "waiting"

    phone = unique_mobile().lstrip("+")
    # an unsigned or wrongly signed post is refused and changes nothing
    assert (await _inbound(client, phone, f"Code: {start['code']}", secret="wrong")).status_code == 403
    # a message without a code is not about confirming: no reply, nothing changes
    assert (await _inbound(client, phone, "Hello, what is OneShort?")).status_code == 200
    assert meta.sent == []
    assert (await client.get(f"{API}/auth/phone/message/status", headers=u.h)).json()["data"]["state"] == "waiting"

    r = await _inbound(client, phone, f"Confirm my OneShort number. Code: {start['code'].lower()}")
    assert r.status_code == 200
    me = (await client.get(f"{API}/users/me", headers=u.h)).json()["data"]
    assert me["mobile_number"] == f"+{phone}" and me["phone_verified"] is True
    status = (await client.get(f"{API}/auth/phone/message/status", headers=u.h)).json()["data"]
    assert status == {"state": "confirmed", "number_last4": phone[-4:]}
    assert meta.sent == [(f"+{phone}", meta.sent[0][1], "reply")] and "confirmed" in meta.sent[0][1]

    # the code works once: someone else sending it later gets nothing
    other_phone = unique_mobile().lstrip("+")
    await _inbound(client, other_phone, f"Code: {start['code']}")
    assert "expired or was already used" in meta.sent[-1][1]
    assert (await client.get(f"{API}/users/me", headers=u.h)).json()["data"]["mobile_number"] == f"+{phone}"
    # the message text is never stored
    stored = [e async for e in container.mongo["whatsapp_events"].find({"number_last4": phone[-4:]})]
    assert stored and all("text" not in e and "body" not in e for e in stored)


async def test_a_number_proved_by_another_account_is_refused(
    client: httpx.AsyncClient, container: Container, meta: _Sender
) -> None:
    owner = await register(client, "Number Owner")
    await container.mongo["users"].update_one({"mobile_number": owner.mobile}, {"$set": {"mobile_verified": True}})
    u = await register(client, "Number Borrower")
    await _clear_number(container, u)
    start = (await client.post(f"{API}/auth/phone/message/start", headers=u.h)).json()["data"]
    await _inbound(client, owner.mobile.lstrip("+"), f"Code: {start['code']}")
    assert "already on another OneShort account" in meta.sent[-1][1]
    assert (await client.get(f"{API}/auth/phone/message/status", headers=u.h)).json()["data"]["state"] == "taken"
    assert (await client.get(f"{API}/users/me", headers=u.h)).json()["data"]["mobile_number"] is None


async def test_off_without_the_app_secret(client: httpx.AsyncClient, container: Container, meta: _Sender) -> None:
    container.settings.whatsapp_meta_app_secret = None
    u = await register(client, "No Secret")
    assert (await client.get(f"{API}/auth/options")).json()["data"]["phone_confirm"] != "message"
    r = await client.post(f"{API}/auth/phone/message/start", headers=u.h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "PHONE_CONFIRM_UNAVAILABLE"
