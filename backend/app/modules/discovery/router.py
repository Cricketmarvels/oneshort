from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import ContainerDep, MatchmakerDep
from app.common.enums import PlayingRole
from app.common.response import ERROR_RESPONSES, signed
from app.common.types import AwareDatetime, parse_object_id
from app.modules.discovery.schemas import (
    PlayerSearchIn,
    PlayerSearchOut,
    TeamSearchIn,
    TeamSearchOut,
)
from app.modules.discovery.service import DiscoveryService

router = APIRouter(prefix="/discovery", tags=["Discovery"], responses=ERROR_RESPONSES)


def service(c: ContainerDep) -> DiscoveryService:
    return DiscoveryService(c)


Svc = Annotated[DiscoveryService, Depends(service)]


@router.post(
    "/players",
    response_model=PlayerSearchOut,
    summary="Find a Player: available players within the radius of the match venue, ranked",
)
async def find_players(req: PlayerSearchIn, user: MatchmakerDep, svc: Svc) -> PlayerSearchOut:
    return signed(await svc.find_players(user, req))


@router.post("/teams", response_model=TeamSearchOut, summary="Find a Team: open matches with vacancies near you")
async def find_teams(req: TeamSearchIn, user: MatchmakerDep, svc: Svc) -> TeamSearchOut:
    return signed(await svc.find_teams(user, req))


# "Ready to play?": the captain's side. Registered ahead of /players/{id} and /matches/{id} so the fixed paths win.
ready_router = APIRouter(tags=["Discovery"], responses=ERROR_RESPONSES)
RadiusQ = Annotated[int, Query(ge=1, le=50, description="One of the allowed search distances (5, 10, 15 or 20 km)")]
BallQ = Annotated[Literal["leather", "tennis"] | None, Query()]


@ready_router.get(
    "/players/available",
    response_model=PlayerSearchOut,
    summary="Available players near you: who said they are free, best fit first, each with the reason",
)
async def available_players(
    user: MatchmakerDep,
    svc: Svc,
    match_id: Annotated[str | None, Query(max_length=24)] = None,
    start_at: Annotated[AwareDatetime | None, Query()] = None,
    end_at: Annotated[AwareDatetime | None, Query()] = None,
    lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lng: Annotated[float | None, Query(ge=-180, le=180)] = None,
    radius_km: RadiusQ = 10,
    role: PlayingRole | None = None,
    ball_type: BallQ = None,
    pays: bool | None = None,
    standby: bool = False,
    page: Annotated[int, Query(ge=1, le=100)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> PlayerSearchOut:
    if match_id:
        parse_object_id(match_id, field="match", not_found=True)
    return signed(
        await svc.available_players(
            user,
            match_id=match_id,
            start_at=start_at,
            end_at=end_at,
            lat=lat,
            lng=lng,
            radius_km=radius_km,
            role=role.value if role else None,
            ball_type=ball_type,
            pays=pays,
            standby=standby,
            page=page,
            page_size=page_size,
        )
    )


@ready_router.put("/matches/{match_id}/save", status_code=204, summary="Save (bookmark) a game to come back to")
async def save_match(match_id: str, user: MatchmakerDep, svc: Svc) -> None:
    await svc.save_match(user, parse_object_id(match_id, field="match", not_found=True), True)


@ready_router.delete("/matches/{match_id}/save", status_code=204, summary="Remove a saved game")
async def unsave_match(match_id: str, user: MatchmakerDep, svc: Svc) -> None:
    await svc.save_match(user, parse_object_id(match_id, field="match", not_found=True), False)


@ready_router.get(
    "/matches/{match_id}/recommended-players",
    response_model=PlayerSearchOut,
    summary="Players free for this match near its ground, best fit first",
)
async def recommended_players(
    match_id: str,
    user: MatchmakerDep,
    svc: Svc,
    radius_km: RadiusQ = 10,
    role: PlayingRole | None = None,
    ball_type: BallQ = None,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> PlayerSearchOut:
    parse_object_id(match_id, field="match", not_found=True)
    return signed(
        await svc.available_players(
            user,
            match_id=match_id,
            start_at=None,
            end_at=None,
            lat=None,
            lng=None,
            radius_km=radius_km,
            role=role.value if role else None,
            ball_type=ball_type,
            pays=None,
            standby=False,
            page=1,
            page_size=page_size,
        )
    )
