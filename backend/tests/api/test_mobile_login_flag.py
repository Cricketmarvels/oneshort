"""The owner can hide mobile login on the login screen: /auth/options reports it."""

from httpx import AsyncClient

from app.core.container import Container


async def test_options_report_mobile_login(client: AsyncClient, container: Container) -> None:
    r = await client.get("/api/v1/auth/options")
    assert r.json()["data"]["mobile_login"] is True
    settings = container.settings
    old = settings.mobile_login_enabled
    settings.mobile_login_enabled = False
    try:
        r = await client.get("/api/v1/auth/options")
        assert r.json()["data"]["mobile_login"] is False
    finally:
        settings.mobile_login_enabled = old
