"""Rough centre points for cities, used when a player has a city on their profile but never shared a map point.

A slot needs a point so captains nearby can find it. A city centre is close enough for a 10 km travel radius,
and it reveals nothing beyond the city the player already chose. Unknown cities fall back to the place search.
"""

from typing import TYPE_CHECKING, Any

from bson import ObjectId

from app.common.types import utcnow

if TYPE_CHECKING:
    from app.core.container import Container

# (lat, lng) — city centres, deliberately rounded to 2 decimals (~1 km).
CITY_POINTS: dict[str, tuple[float, float]] = {
    "noida": (28.54, 77.39),
    "greater noida": (28.47, 77.50),
    "delhi": (28.63, 77.22),
    "new delhi": (28.61, 77.21),
    "gurugram": (28.46, 77.03),
    "gurgaon": (28.46, 77.03),
    "ghaziabad": (28.67, 77.45),
    "faridabad": (28.41, 77.32),
    "mumbai": (19.08, 72.88),
    "navi mumbai": (19.03, 73.03),
    "thane": (19.22, 72.98),
    "pune": (18.52, 73.86),
    "bengaluru": (12.97, 77.59),
    "bangalore": (12.97, 77.59),
    "hyderabad": (17.39, 78.49),
    "chennai": (13.08, 80.27),
    "kolkata": (22.57, 88.36),
    "ahmedabad": (23.02, 72.57),
    "jaipur": (26.91, 75.79),
    "lucknow": (26.85, 80.95),
    "chandigarh": (30.73, 76.78),
    "mohali": (30.70, 76.72),
    "indore": (22.72, 75.86),
    "bhopal": (23.26, 77.41),
    "kochi": (9.93, 76.27),
    "surat": (21.17, 72.83),
    "nagpur": (21.15, 79.09),
    "patna": (25.59, 85.14),
    "dehradun": (30.32, 78.03),
    "modinagar": (28.83, 77.58),
    "meerut": (28.98, 77.71),
}


def city_point(city: str | None) -> dict[str, Any] | None:
    if not city:
        return None
    hit = CITY_POINTS.get(" ".join(city.lower().replace(",", " ").split()))
    return {"type": "Point", "coordinates": [hit[1], hit[0]]} if hit else None


async def _team_ground_point(c: "Container", user_id: ObjectId) -> dict[str, Any] | None:
    async for m in c.mongo["team_members"].find({"user_id": user_id, "status": "active"}, {"team_id": 1}).limit(5):
        team = await c.mongo["teams"].find_one({"_id": m["team_id"], "location": {"$ne": None}}, {"location": 1})
        coords = ((team or {}).get("location") or {}).get("coordinates")
        if coords:
            return {"type": "Point", "coordinates": [round(coords[0], 2), round(coords[1], 2)]}
    return None


async def home_point_from_city(c: "Container", user_id: ObjectId, prof: dict[str, Any] | None) -> dict[str, Any] | None:
    """No map point on the profile: use the centre of the player's city (or, with no city, the area of the ground
    their team plays at), and remember it on the profile.

    Most profiles only carry a city (sign-up asks for the city, not a pin). Used by Share availability and by
    Find a player / nearby leaderboards, which otherwise fail with "share your location".
    """
    city = (prof or {}).get("city")
    if not city:
        u = await c.mongo["users"].find_one({"_id": user_id}, {"city": 1})
        city = (u or {}).get("city")
    point = city_point(city)
    if point is None and city:
        from app.modules.venues.router import suggest_places  # local: venues imports heavier modules

        want = str(city).strip().lower()
        found = [
            f
            for f in await suggest_places(c, str(city), None, None)
            if want in (f.city or "").lower() or want == (f.name or "").lower()  # not a fuzzy near-miss
        ]
        if found:
            point = {"type": "Point", "coordinates": [round(found[0].lng, 2), round(found[0].lat, 2)]}
    if point is None:  # no city either: where their team plays (the ground's area, rounded to ~1 km)
        point = await _team_ground_point(c, user_id)
    if point is not None:
        await c.mongo["player_profiles"].update_one(
            {"user_id": user_id, "home_location": {"$in": [None, ""]}},
            {"$set": {"home_location": point, "updated_at": utcnow()}},
        )
    return point
