"""Faster opens: a fresh server skips index work it has already done, and the home game list works without a pin."""

import httpx
from fastapi import FastAPI

from app.core.container import Container
from app.infrastructure.database.indexes import INDEXES, SCHEMA_META, ensure_indexes, schema_fingerprint
from tests.conftest import register

API = "/api/v1"


async def test_unchanged_definitions_skip_index_work(app: FastAPI, container: Container) -> None:
    # the app's startup already applied everything and recorded the fingerprint
    meta = await container.mongo[SCHEMA_META].find_one({"_id": "indexes"})
    assert meta and meta["fingerprint"] == schema_fingerprint()
    assert await ensure_indexes(container.mongo) is False  # a cold start now costs one read


async def test_changed_definitions_are_applied(container: Container) -> None:
    coll, models = next(iter(INDEXES.items()))
    name = models[0].document["name"]
    await container.mongo[coll].drop_index(name)
    await container.mongo[SCHEMA_META].update_one({"_id": "indexes"}, {"$set": {"fingerprint": "an older deploy"}})
    assert await ensure_indexes(container.mongo) is True
    assert name in await container.mongo[coll].index_information()
    assert await ensure_indexes(container.mongo) is False


async def test_forced_run_recreates_a_dropped_index(container: Container) -> None:
    coll, models = next(iter(INDEXES.items()))
    name = models[0].document["name"]
    await container.mongo[coll].drop_index(name)
    assert await ensure_indexes(container.mongo, force=True) is True
    assert name in await container.mongo[coll].index_information()


async def test_home_game_list_works_for_a_city_only_player(client: httpx.AsyncClient) -> None:
    u = await register(client, "Games Near City", city="Bengaluru")
    r = await client.put(f"{API}/players/me", headers=u.h, json={"primary_role": "batsman", "secondary_roles": []})
    assert r.status_code == 200, r.text
    r = await client.post(f"{API}/discovery/teams", headers=u.h, json={"radius_km": 20, "page_size": 6})
    assert r.status_code == 200, r.text  # was 422 LOCATION_REQUIRED
