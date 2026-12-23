"""Change password while signed in: needs the current password, keeps this device signed in and signs out the
others; wrong guesses are limited and never sign the player out."""

import httpx

from app.core.container import Container
from tests.api.test_accounts import form

API = "/api/v1"
OLD, NEW = "LongerPass2026!", "Fresher#Pass2027"


async def signup(client: httpx.AsyncClient) -> tuple[str, dict[str, str], str]:
    f = form()
    r = await client.post(f"{API}/auth/register/email", json=f)
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    return str(f["email"]), {"Authorization": f"Bearer {d['access_token']}"}, d["refresh_token"]


async def login(client: httpx.AsyncClient, email: str, pw: str) -> httpx.Response:
    return await client.post(f"{API}/auth/login", json={"email": email, "password": pw})


async def change(client: httpx.AsyncClient, h: dict[str, str], cur: str, new: str) -> httpx.Response:
    return await client.post(
        f"{API}/auth/change-password", headers=h, json={"current_password": cur, "new_password": new}
    )


async def test_change_password_signs_out_other_devices_only(client: httpx.AsyncClient) -> None:
    email, h, _ = await signup(client)
    other = (await login(client, email, OLD)).json()["data"]
    other_h = {"Authorization": f"Bearer {other['access_token']}"}

    assert (await change(client, h, OLD, NEW)).status_code == 204
    # this device carries on; the other phone is signed out at once
    assert (await client.get(f"{API}/users/me", headers=h)).status_code == 200
    assert (await client.get(f"{API}/users/me", headers=other_h)).status_code == 401
    assert (await client.post(f"{API}/auth/refresh", json={"refresh_token": other["refresh_token"]})).status_code == 401
    # only the new password works now
    assert (await login(client, email, OLD)).status_code == 401
    assert (await login(client, email, NEW)).status_code == 200


async def test_wrong_current_password_is_a_form_error_and_limited(client: httpx.AsyncClient) -> None:
    email, h, _ = await signup(client)
    r = await change(client, h, "NotMine#2026", NEW)
    assert r.status_code == 422 and r.json()["error"]["code"] == "WRONG_PASSWORD"
    assert (await client.get(f"{API}/users/me", headers=h)).status_code == 200  # still signed in
    for _ in range(4):
        await change(client, h, "NotMine#2026", NEW)
    locked = await change(client, h, OLD, NEW)  # even the right one waits once the limit is hit
    assert locked.status_code == 429 and locked.json()["error"]["code"] == "PASSWORD_CHANGE_LOCKED"
    assert (await login(client, email, OLD)).status_code == 200


async def test_rules_for_the_new_password(client: httpx.AsyncClient) -> None:
    _, h, _ = await signup(client)
    assert (await change(client, h, OLD, "weakpass")).status_code == 422
    same = await change(client, h, OLD, OLD)
    assert same.status_code == 422 and same.json()["error"]["code"] == "SAME_PASSWORD"
    assert (
        await client.post(f"{API}/auth/change-password", json={"current_password": OLD, "new_password": NEW})
    ).status_code == 401


async def test_account_without_password_is_told_to_use_forgot_password(
    client: httpx.AsyncClient, container: Container
) -> None:
    email, h, _ = await signup(client)
    await container.mongo["users"].update_one({"email": email}, {"$unset": {"password_hash": ""}})
    r = await change(client, h, OLD, NEW)
    assert r.status_code == 409 and r.json()["error"]["code"] == "NO_PASSWORD"
