"""Who opened OneShort: personal links, app-open events, admin feed and alerts."""

import httpx
from bson import ObjectId

from app.core.container import Container
from tests.conftest import register

API = "/api/v1"


async def make_admin(client: httpx.AsyncClient, container: Container) -> dict[str, str]:
    admin = await register(client, "Site Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    # roles live in the token: log in again so the new role is carried
    return admin.h


async def test_personal_link_names_the_person_and_the_admin_sees_the_open(
    client: httpx.AsyncClient, container: Container
) -> None:
    admin = await register(client, "Site Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    ah = admin.h
    # the token still says "player": refresh the access token so the admin role is present
    r = await client.post(f"{API}/auth/refresh", json={"refresh_token": admin.refresh})
    assert r.status_code == 200, r.text
    ah = {"Authorization": f"Bearer {r.json()['data']['access_token']}"}

    r = await client.post(
        f"{API}/admin/invites", headers=ah, json={"name": "Ayush Sharma", "greeting": "See you Sunday"}
    )
    assert r.status_code == 201, r.text
    inv = r.json()["data"]
    assert inv["url"].endswith(f"/i/{inv['token']}") and inv["opens"] == 0

    # anyone can resolve the link to a name (no login)
    r = await client.get(f"{API}/presence/invite/{inv['token']}")
    assert r.status_code == 200 and r.json()["data"] == {"name": "Ayush Sharma", "greeting": "See you Sunday"}
    assert (await client.get(f"{API}/presence/invite/nope")).status_code == 404

    # opening the app from that link is recorded under the name
    body = {
        "token": inv["token"],
        "device_id": "device-ayush-0001",
        "path": "/",
        "standalone": False,
        "tz": "Asia/Kolkata",
    }
    r = await client.post(f"{API}/presence/open", json=body)
    assert r.status_code == 200 and r.json()["data"] == {"recorded": True, "name": "Ayush Sharma"}
    # a second open from the same device within minutes is not counted twice
    r = await client.post(f"{API}/presence/open", json=body)
    assert r.json()["data"]["recorded"] is False

    feed = (await client.get(f"{API}/admin/presence/recent", headers=ah)).json()["data"]
    assert feed[0]["name"] == "Ayush Sharma" and feed[0]["kind"] == "invite" and feed[0]["path"] == "/"
    stats = (await client.get(f"{API}/admin/presence/stats", headers=ah)).json()["data"]
    assert stats["today"] >= 1 and stats["online_now"] >= 1 and stats["alerts"] == "off"
    links = (await client.get(f"{API}/admin/invites", headers=ah)).json()["data"]
    assert links[0]["opens"] == 1 and links[0]["last_opened_at"] is not None

    # revoked links stop resolving
    r = await client.post(f"{API}/admin/invites/{inv['id']}/revoke", headers=ah)
    assert r.status_code == 200 and r.json()["data"]["revoked_at"] is not None
    assert (await client.get(f"{API}/presence/invite/{inv['token']}")).status_code == 404


async def test_signed_in_opens_use_the_account_name_and_anonymous_opens_are_counted(
    client: httpx.AsyncClient,
) -> None:
    p = await register(client, "Rahul Menon")
    r = await client.post(
        f"{API}/presence/open", headers=p.h, json={"device_id": "device-rahul-0001", "path": "/matches"}
    )
    assert r.status_code == 200 and r.json()["data"] == {"recorded": True, "name": "Rahul Menon"}
    r = await client.post(f"{API}/presence/open", json={"device_id": "device-anon-00001"})
    assert r.json()["data"] == {"recorded": True, "name": "Someone new"}


async def test_presence_admin_routes_need_the_admin_role(client: httpx.AsyncClient) -> None:
    p = await register(client, "Just A Player")
    for method, path in (
        ("GET", "/admin/presence/recent"),
        ("GET", "/admin/presence/stats"),
        ("GET", "/admin/invites"),
        ("POST", "/admin/invites/from-accounts"),
    ):
        r = await client.request(method, f"{API}{path}", headers=p.h)
        assert r.status_code == 403, (path, r.text)
    assert (await client.get(f"{API}/admin/presence/recent")).status_code == 401


async def test_bulk_links_cover_every_account_once(client: httpx.AsyncClient, container: Container) -> None:
    admin = await register(client, "Site Admin")
    await container.mongo["users"].update_one({"_id": ObjectId(admin.id)}, {"$addToSet": {"roles": "admin"}})
    r = await client.post(f"{API}/auth/refresh", json={"refresh_token": admin.refresh})
    ah = {"Authorization": f"Bearer {r.json()['data']['access_token']}"}
    await register(client, "Player One")
    first = (await client.post(f"{API}/admin/invites/from-accounts", headers=ah)).json()["data"]
    assert first["created"] >= 2
    second = (await client.post(f"{API}/admin/invites/from-accounts", headers=ah)).json()["data"]
    assert second["created"] == 0 and second["existing"] >= first["created"]


async def test_an_anonymous_open_is_renamed_once_the_person_signs_up(
    client: httpx.AsyncClient, container: Container
) -> None:
    """The app reports its first open before sign-up; the same entry must carry the person's name afterwards."""
    device = "device-signup-0001"
    r = await client.post(f"{API}/presence/open", json={"device_id": device, "path": "/welcome"})
    assert r.json()["data"] == {"recorded": True, "name": "Someone new"}

    new = await register(client, "Fresh Signup")
    r = await client.post(f"{API}/presence/open", json={"device_id": device, "path": "/"}, headers=new.h)
    assert r.json()["data"] == {"recorded": True, "name": "Fresh Signup"}

    rows = [d async for d in container.mongo["app_opens"].find({"device_id": device})]
    assert len(rows) == 1  # renamed in place, not duplicated
    assert rows[0]["name"] == "Fresh Signup" and rows[0]["kind"] == "user" and str(rows[0]["user_id"]) == new.id

    # the same person again within the window is still deduplicated
    r = await client.post(f"{API}/presence/open", json={"device_id": device, "path": "/"}, headers=new.h)
    assert r.json()["data"]["recorded"] is False
