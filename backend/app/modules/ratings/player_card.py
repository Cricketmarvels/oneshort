"""Captains and teammates rate a player's cricket out of 10, and the player's rating card combines it all.

Who can rate: someone who runs a team or match the player is in (counts as a captain), or who plays alongside them.
One vote per person per player; voting again replaces it. Nobody sees who gave which score.
"""

from typing import Any

from bson import ObjectId

from app.api.dependencies import CurrentUser
from app.common.enums import NotificationType
from app.common.types import utcnow
from app.core.container import Container
from app.core.exceptions import Forbidden, NotFound
from app.modules.competition.common import managed_team_ids, member_team_ids
from app.modules.players.service import starting_rating_out
from app.modules.rating_engine.card import Sources, Vote, all_rounder, blend, overall
from app.modules.ratings.card_schemas import RatingCardOut, SkillVoteIn

SKILLS = {"batting": "bat", "bowling": "bowl", "fielding": "field"}


class PlayerCardService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.votes = c.mongo["skill_votes"]

    async def card(
        self,
        uid: ObjectId,
        prof: dict[str, Any] | None,
        rating: dict[str, Any] | None,
        votes: list[dict[str, Any]] | None = None,
    ) -> RatingCardOut:
        if votes is None:
            votes = [v async for v in self.votes.find({"player_id": uid})]
        own = starting_rating_out(prof)
        disc = (rating or {}).get("disc") or {}

        def verified(key: str) -> tuple[float, float] | None:
            d = disc.get(key)
            return (d["r"], d["rd"]) if d and d.get("n") else None

        own_points = {"batting": own and own.batting, "bowling": own and own.bowling}
        scores: dict[str, float | None] = {}
        for skill, key in SKILLS.items():
            mine = own_points.get(skill)
            given = tuple(Vote(v["scores"][skill], v["captain"]) for v in votes if skill in v["scores"])
            scores[key] = blend(Sources(mine.rating if mine else None, verified(key), given))
        impact = blend(Sources(verified=verified("impact")))
        captains = sum(1 for v in votes if v["captain"])
        return RatingCardOut(
            overall=overall({**scores, "impact": impact}, (prof or {}).get("primary_role")),
            batting=scores["bat"],
            bowling=scores["bowl"],
            fielding=scores["field"],
            all_rounder=all_rounder(scores["bat"], scores["bowl"]),
            own_numbers=own is not None,
            captains=captains,
            teammates=len(votes) - captains,
            verified_matches=(rating or {}).get("matches", 0),
        )

    async def load(self, uid: ObjectId) -> RatingCardOut:
        prof = await self.c.mongo["player_profiles"].find_one({"user_id": uid})
        return await self.card(uid, prof, await self.c.mongo["player_ratings"].find_one({"user_id": uid}))

    async def relation(self, viewer: ObjectId, player: ObjectId) -> str | None:
        """'captain', 'teammate' or None (may not rate)."""
        if viewer == player:
            return None
        blocked = {"$or": [{"user_id": viewer, "blocked_id": player}, {"user_id": player, "blocked_id": viewer}]}
        if await self.c.mongo["user_blocks"].find_one(blocked, {"_id": 1}):
            return None
        teams = set(await member_team_ids(self.c, player))
        if teams & set(await managed_team_ids(self.c, viewer)):
            return "captain"
        rosters = self.c.mongo["match_rosters"]
        seats = [r["match_id"] async for r in rosters.find({"player_id": player, "is_active": True}, {"match_id": 1})]
        played = [
            m
            async for m in self.c.mongo["matches"].find(
                {"_id": {"$in": seats}, "start_at": {"$lte": utcnow()}, "match_status": {"$ne": "cancelled"}},
                {"captain_id": 1},
            )
        ]
        if any(m["captain_id"] == viewer for m in played):
            return "captain"
        if teams & set(await member_team_ids(self.c, viewer)):
            return "teammate"
        both = {"player_id": viewer, "is_active": True, "match_id": {"$in": [m["_id"] for m in played]}}
        return "teammate" if await rosters.find_one(both, {"_id": 1}) else None

    async def my_vote(self, viewer: ObjectId, player: ObjectId) -> SkillVoteIn | None:
        v = await self.votes.find_one({"player_id": player, "reviewer_id": viewer})
        return SkillVoteIn(**v["scores"]) if v else None

    async def vote(self, user: CurrentUser, player: ObjectId, data: SkillVoteIn) -> RatingCardOut:
        users, profiles = self.c.mongo["users"], self.c.mongo["player_profiles"]
        active = await users.find_one({"_id": player, "account_status": {"$ne": "deleted"}}, {"_id": 1})
        if not active or not await profiles.find_one({"user_id": player}, {"_id": 1}):
            raise NotFound("Player not found")
        rel = await self.relation(user.id, player)
        if rel is None:
            raise Forbidden("You can rate players from your own teams and matches", code="NOT_PLAYED_TOGETHER")
        now = utcnow()
        res = await self.votes.update_one(
            {"player_id": player, "reviewer_id": user.id},
            {
                "$set": {
                    "scores": data.model_dump(exclude_none=True),
                    "captain": rel == "captain",
                    "updated_at": now,
                },
                "$setOnInsert": {"created_at": now},
            },
            upsert=True,
        )
        await self.c.audit.log(
            actor_id=user.id,
            action="rating.skill_vote",
            entity_type="user",
            entity_id=player,
            new_value={"as": rel},
            request_id=user.request_id,
        )
        card = await self.load(player)
        if res.upserted_id is not None:  # changing a vote stays quiet
            await self.c.notifications.notify(
                [player],
                NotificationType.RATING_RECEIVED,
                f"A {rel} rated your game",
                f"Your rating is now {card.overall} out of 10.",
                {"player_id": player},
            )
        return card

    async def remove_vote(self, user: CurrentUser, player: ObjectId) -> RatingCardOut:
        await self.votes.delete_one({"player_id": player, "reviewer_id": user.id})
        return await self.load(player)
