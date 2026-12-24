"""Leaderboard speed check with made-up players. Local only: refuses any database that is not on 127.0.0.1.

Usage (API already running on PERF_API against the database PERF_DB):
    uv run python scripts/leaderboard_perf.py
Fills PERF_DB with synthetic players in steps (100, 1,000, 10,000, 100,000), times GET /players/leaderboard at each
step, prints a table, and drops PERF_DB at the end. Names, numbers and locations are generated; no real data is read.
"""

import os
import random
import statistics
import time
import uuid
from typing import Any

import httpx
from bson import ObjectId
from pymongo import MongoClient

URI = os.environ.get("PERF_MONGODB_URI", "mongodb://127.0.0.1:27018/?replicaSet=rs0")
DB = os.environ.get("PERF_DB", "cricket_perf")
API = os.environ.get("PERF_API", "http://127.0.0.1:8003") + "/api/v1"
STEPS = [int(s) for s in os.environ.get("PERF_STEPS", "100,1000,10000,100000").split(",")]
CENTRE = (12.30, 60.40)  # open sea: nobody real lives here
assert "127.0.0.1" in URI and "127.0.0.1" in API and DB.endswith("_perf"), "local synthetic database only"

BAT = {
    "role": "batsman",
    "matches": 60,
    "years_playing": 6,
    "batting": {"best_runs": 87, "best_balls": 42, "strike_rate": 138, "fours": 140, "sixes": 45},
}


def sign_up(c: httpx.Client) -> tuple[dict[str, str], str]:
    mobile = "+9199" + str(random.randint(10_000_000, 99_999_999))
    body = {
        "full_name": "Perf Viewer",
        "mobile_number": mobile,
        "email": f"{mobile[1:]}@example.com",
        "city": "Perfville",
    }
    r = c.post(f"{API}/auth/register", json=body)
    r.raise_for_status()
    code = r.json()["data"]["otp"]["dev_otp"]
    profile = {k: body[k] for k in ("full_name", "email", "city")}
    r = c.post(
        f"{API}/auth/verify-otp",
        json={"mobile_number": mobile, "code": code, "purpose": "register", "profile": profile},
    )
    r.raise_for_status()
    d = r.json()["data"]
    h = {"Authorization": f"Bearer {d['access_token']}"}
    r = c.post(
        f"{API}/users/me/registration",
        headers=h,
        json={"full_name": body["full_name"], "email": body["email"], "play_as": "player"},
    )
    r.raise_for_status()
    version = c.get(f"{API}/agreements/current").json()["data"]["version"]
    r = c.post(
        f"{API}/agreements/acceptance",
        headers=h,
        json={"version": version, "accepted": True, "age_confirmed": True, "privacy_acknowledged": True},
    )
    r.raise_for_status()
    r = c.put(
        f"{API}/players/me",
        headers=h,
        json={"primary_role": "batsman", "home_location": {"lat": CENTRE[0], "lng": CENTRE[1]}, "locality": "Perf"},
    )
    r.raise_for_status()
    r = c.put(f"{API}/players/me/career", headers=h, json=BAT)
    r.raise_for_status()
    return h, d["user"]["id"]


# One rating record from local seed or test data (demo player), used only as the shape for synthetic ones.
TEMPLATE: dict[str, Any] = next(
    (
        d
        for name in (os.environ.get("PERF_TEMPLATE_DB", "cricket_e2e"), "cricket_platform")
        if (
            d := MongoClient(URI)[name].player_ratings.find_one(
                {"matches": {"$gte": 1}, "scores.overall": {"$ne": None}}
            )
        )
    ),
    {},
)
assert TEMPLATE, "no sample rating record in the local databases"


def grow(db: Any, viewer: ObjectId, have: int, want: int) -> None:
    """Clone the viewer's own documents into `want - have` more players: 3 in 4 self-rated, 1 in 4 with verified matches."""
    user = db.users.find_one({"_id": viewer})
    prof = db.player_profiles.find_one({"user_id": viewer})
    users, profs, ratings = [], [], []
    for i in range(have, want):
        uid = ObjectId()
        tag = uuid.uuid4().hex[:12]
        u = {
            **user,
            "_id": uid,
            "full_name": f"Synthetic Player {i}",
            "mobile_number": f"+9188{i:010d}",
            "email": f"{tag}@example.com",
        }
        for k in list(u):
            if k.endswith("_norm") or k in ("email_lower", "mobile_hash"):
                u[k] = tag
        lat = CENTRE[0] + random.uniform(-0.13, 0.13)
        lng = CENTRE[1] + random.uniform(-0.13, 0.13)
        p = {
            **prof,
            "_id": ObjectId(),
            "user_id": uid,
            "home_location": {"type": "Point", "coordinates": [lng, lat]},
            "primary_role": random.choice(["batsman", "bowler", "all_rounder", "wicket_keeper"]),
        }
        p["career"] = {**prof["career"], "matches": random.randint(5, 200)}
        users.append(u)
        profs.append(p)
        if i % 4 == 0:
            r = {**TEMPLATE, "_id": ObjectId(), "user_id": uid, "matches": random.randint(1, 80)}
            r["scores"] = {
                k: (random.uniform(900, 2100) if isinstance(v, (int, float)) else v)
                for k, v in TEMPLATE["scores"].items()
            }
            ratings.append(r)
        if len(users) >= 5000 or i == want - 1:
            db.users.insert_many(users, ordered=False)
            db.player_profiles.insert_many(profs, ordered=False)
            if ratings:
                db.player_ratings.insert_many(ratings, ordered=False)
            users, profs, ratings = [], [], []


def timed(
    c: httpx.Client, h: dict[str, str], params: dict[str, Any], n: int = 5
) -> tuple[float, float, dict[str, Any]]:
    ms = []
    body: dict[str, Any] = {}
    for _ in range(n):
        t = time.perf_counter()
        r = c.get(f"{API}/players/leaderboard", headers=h, params=params)
        ms.append((time.perf_counter() - t) * 1000)
        r.raise_for_status()
        body = r.json()
    return statistics.median(ms), max(ms), body


def main() -> None:
    db = MongoClient(URI)[DB]
    with httpx.Client(timeout=120) as c:
        h, vid = sign_up(c)
        viewer = ObjectId(vid)
        have = 1
        cases = [
            ("Near me 20 km, overall, page 1", {"scope": "20km", "page_size": 50}),
            ("Near me 20 km, overall, page 3", {"scope": "20km", "page_size": 50, "page": 3}),
            ("Near me 20 km, batting", {"scope": "20km", "category": "batting", "page_size": 50}),
            ("Near me 20 km, bowlers only", {"scope": "20km", "role": "bowler", "page_size": 50}),
            ("City, overall", {"scope": "city", "city": "Perfville", "page_size": 50}),
            ("All of India, overall", {"scope": "national", "page_size": 50}),
        ]
        print("| Players | Request | Median ms | Slowest ms | Verified total | Self-rated total | Reply KB |")
        print("|---|---|---|---|---|---|---|")
        for n in STEPS:
            grow(db, viewer, have, n)
            have = n
            for label, params in cases:
                med, worst, body = timed(c, h, params)
                kb = len(httpx.Response(200, json=body).content) / 1024
                print(
                    f"| {n:,} | {label} | {med:.0f} | {worst:.0f} | {body['meta']['total']:,} | {body.get('estimated_total', 0):,} | {kb:.0f} |",
                    flush=True,
                )
    MongoClient(URI).drop_database(DB)
    print("dropped", DB)


if __name__ == "__main__":
    main()
