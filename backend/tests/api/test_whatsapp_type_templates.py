"""A match notification whose type has its own WhatsApp template is sent as that template; others stay general."""

import httpx
import pytest
from bson import ObjectId

from app.common.enums import NotificationType
from app.common.types import utcnow
from app.core.container import Container
from tests.conftest import register

API = "/api/v1"


class _Fake:
    configured = True
    kinds = frozenset({"notify", "notify:match_reminder", "notify:match_starting"})

    def __init__(self) -> None:
        self.sent: list[tuple[str, list[str], str]] = []

    async def send(self, to_e164: str, body: str, params: list[str], kind: str = "invite") -> str:
        self.sent.append((to_e164, params, kind))
        return "sent"


@pytest.fixture
def fake(container: Container):  # type: ignore[no-untyped-def]
    original = container.whatsapp
    f = _Fake()
    container.whatsapp = f  # type: ignore[assignment]
    yield f
    container.whatsapp = original


async def test_match_reminder_uses_its_own_template_and_others_do_not(
    client: httpx.AsyncClient, container: Container, fake: _Fake
) -> None:
    u = await register(client, "Template Player")
    await client.put(f"{API}/users/me", headers=u.h, json={"notification_prefs": {"whatsapp": True}})
    uid = ObjectId((await client.get(f"{API}/users/me", headers=u.h)).json()["data"]["id"])
    await container.mongo["users"].update_one({"_id": uid}, {"$set": {"mobile_verified": True}})
    mid = (
        await container.mongo["matches"].insert_one(
            {"title": "Sunday\n  T20", "match_code": f"T{ObjectId()}", "created_at": utcnow()}
        )
    ).inserted_id
    try:
        n = container.notifications
        link = n.link
        assert link
        await n.notify(
            [uid], NotificationType.MATCH_REMINDER, "Match reminder: Sunday T20", "7 AM at\nNoida.", {"match_id": mid}
        )
        await n.notify(
            [uid],
            NotificationType.MATCH_STARTING,
            "Pads on!",
            "First ball at 7 AM.",
            {"match_id": mid, "map_url": "https://maps.test/x"},
        )
        await n.notify(
            [uid], NotificationType.MATCH_CANCELLED, "Sunday T20 cancelled", "Reason: rain", {"match_id": mid}
        )
        await n.notify([uid], NotificationType.MATCH_REMINDER, "Match reminder: gone", "x", {"match_id": ObjectId()})
    finally:
        await container.mongo["matches"].delete_one({"_id": mid})
    assert [(k, p) for _, p, k in fake.sent] == [
        ("notify:match_reminder", ["Sunday T20", "7 AM at Noida.", f"{link}/match/{mid}"]),
        ("notify:match_starting", ["Sunday T20", "First ball at 7 AM.", "https://maps.test/x"]),  # its own link
        ("notify", ["Sunday T20 cancelled", "Reason: rain", link]),  # no template of its own
        ("notify", ["Match reminder: gone", "x", link]),  # match not found: general message
    ]
