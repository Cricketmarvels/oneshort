"""Demo-data helper for the voice recruitment reel. Touches ONLY the local test database (never UAT or production).

  uv run -q python demo_db.py clean              remove earlier reel demo accounts and what they own
  uv run -q python demo_db.py venue              add the fictional ground
  uv run -q python demo_db.py verify <email>     mark a demo account's number as confirmed (hides the home prompt)
  uv run -q python demo_db.py endmatch <id>      move a demo match into the past so the result can be recorded
"""
import sys
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from pymongo import MongoClient

URI, DB = "mongodb://127.0.0.1:27018", "cricket_e2e"   # fixed on purpose: the isolated local stack
db = MongoClient(URI)[DB]
DOMAIN = "@voicereel.example.in"
VENUE = {"name": "Sector 150 Sports Ground", "address": "Noida-Greater Noida Expressway", "area": "Sector 150", "city": "Noida",
         "location": {"type": "Point", "coordinates": [77.4787, 28.4336]}}

cmd = sys.argv[1]
if cmd == "clean":
    ids = [u["_id"] for u in db.users.find({"email": {"$regex": DOMAIN.replace(".", r"\.") + "$"}}, {"_id": 1})]
    teams = [t["_id"] for t in db.teams.find({"captain_id": {"$in": ids}}, {"_id": 1})]
    matches = [m["_id"] for m in db.matches.find({"$or": [{"captain_id": {"$in": ids}}, {"team_id": {"$in": teams}}]}, {"_id": 1})]
    for col, q in [("availability", {"user_id": {"$in": ids}}), ("availabilities", {"user_id": {"$in": ids}}), ("player_profiles", {"user_id": {"$in": ids}}),
                   ("team_members", {"team_id": {"$in": teams}}), ("invitations", {"match_id": {"$in": matches}}),
                   ("notifications", {"user_id": {"$in": ids}}), ("matches", {"_id": {"$in": matches}}), ("teams", {"_id": {"$in": teams}}),
                   ("users", {"_id": {"$in": ids}})]:
        if col in db.list_collection_names():
            db[col].delete_many(q)
    print("cleaned", len(ids), "demo accounts")
elif cmd == "venue":
    db.venues.update_one({"name": VENUE["name"]}, {"$set": VENUE}, upsert=True)
    print("venue ready")
elif cmd == "verify":
    assert sys.argv[2].endswith(DOMAIN), "demo accounts only"
    r = db.users.update_one({"email": sys.argv[2]}, {"$set": {"mobile_verified": True, "phone_verified_at": datetime.now(timezone.utc)}})
    print("verified", r.modified_count)
elif cmd == "endmatch":
    m = db.matches.find_one({"_id": ObjectId(sys.argv[2])})
    cap = db.users.find_one({"_id": m["captain_id"]})
    assert cap["email"].endswith(DOMAIN), "demo matches only"
    # the same 7:00 AM India-time slot, on the most recent Sunday that has already finished
    start = m["start_at"].replace(tzinfo=timezone.utc)
    length = m["end_at"].replace(tzinfo=timezone.utc) - start
    while start + length > datetime.now(timezone.utc) - timedelta(minutes=10):
        start -= timedelta(days=7)
    db.matches.update_one({"_id": m["_id"]}, {"$set": {"start_at": start, "end_at": start + length}})
    print("match moved to", start.date())
