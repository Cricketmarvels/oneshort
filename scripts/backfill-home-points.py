"""Give players without a map point an approximate one, so Find a player can find them.

    cd backend && uv run python ../scripts/backfill-home-points.py uat           # dry run on UAT
    cd backend && uv run python ../scripts/backfill-home-points.py uat --run     # apply on UAT
    cd backend && uv run python ../scripts/backfill-home-points.py prod --run    # production: only on "go live"

Same rules as the app (app/modules/availability/city_points.py): the city's centre, else the area of the ground
their team plays at, rounded to ~1 km. Only profiles with no point are touched; a player's own pin is never changed.
"""

import re
import sys
from pathlib import Path

from pymongo import MongoClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.common.types import utcnow  # noqa: E402
from app.modules.availability.city_points import city_point  # noqa: E402

DBS = {"uat": "cricket_platform_uat", "prod": "cricket_platform"}


def main() -> None:
    which = sys.argv[1] if len(sys.argv) > 1 else ""
    if which not in DBS:
        raise SystemExit("usage: backfill-home-points.py uat|prod [--run]")
    run = "--run" in sys.argv
    uri = re.search(r"mongodb\+srv://\S+", (ROOT / "backend/atlas-credentials.env").read_text()).group(0).strip("'\"")
    db = MongoClient(uri, tz_aware=True, w="majority")[DBS[which]]
    done = skipped = 0
    for p in db.player_profiles.find({"$or": [{"home_location": None}, {"home_location": {"$exists": False}}, {"home_location": ""}]}):
        u = db.users.find_one({"_id": p["user_id"]}, {"full_name": 1, "city": 1}) or {}
        point, why = city_point(p.get("city") or u.get("city")), "city"
        if point is None:
            why = "team ground"
            for m in db.team_members.find({"user_id": p["user_id"], "status": "active"}, {"team_id": 1}):
                t = db.teams.find_one({"_id": m["team_id"]}, {"location": 1, "team_name": 1}) or {}
                c = (t.get("location") or {}).get("coordinates")
                if c:
                    point = {"type": "Point", "coordinates": [round(c[0], 2), round(c[1], 2)]}
                    why = f"team ground ({t.get('team_name')})"
                    break
        if point is None:
            skipped += 1
            print(f"  no city or team: {u.get('full_name', '?')}")
            continue
        done += 1
        print(f"  {u.get('full_name', '?')}: from {why}")
        if run:
            db.player_profiles.update_one(
                {"_id": p["_id"], "$or": [{"home_location": None}, {"home_location": {"$exists": False}}, {"home_location": ""}]},
                {"$set": {"home_location": point, "updated_at": utcnow()}},
            )
    print(f"{which}: {done} profile(s) {'updated' if run else 'would be updated'}, {skipped} left without a point.")


if __name__ == "__main__":
    main()
