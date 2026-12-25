""" "One Short?" routes. Captain routes act only on matches the caller manages; player routes only on the caller's
own invitation. Anything else answers 404, so nothing about someone else's search or invitation is revealed.
Reading (GET) never accepts an invitation."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import ContainerDep, MatchmakerDep, UserDep
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import parse_object_id
from app.modules.one_short.schemas import (
    OneShortDraftOut,
    OneShortExpandIn,
    OneShortExtendIn,
    OneShortInviteOut,
    OneShortPreviewIn,
    OneShortPreviewOut,
    OneShortReadIn,
    OneShortSearchOut,
    OneShortStartIn,
)
from app.modules.one_short.service import OneShortService

router = APIRouter(tags=["One Short"], responses=ERROR_RESPONSES)


def service(c: ContainerDep) -> OneShortService:
    return OneShortService(c)


Svc = Annotated[OneShortService, Depends(service)]


@router.post(
    "/one-short/read",
    response_model=Envelope[OneShortDraftOut],
    summary="Read a typed or spoken sentence into roles, day and distance (looks nothing up, sends nothing)",
)
async def read(data: OneShortReadIn, user: UserDep, svc: Svc) -> Envelope[OneShortDraftOut]:
    del user  # any signed-in person; the sentence is only read
    return ok(svc.read(data.text))


@router.post(
    "/one-short/preview",
    response_model=Envelope[OneShortPreviewOut],
    summary="Read a request and list who would be asked (sends nothing)",
)
async def preview(data: OneShortPreviewIn, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortPreviewOut]:
    return ok(await svc.preview(user, data))


@router.post(
    "/one-short/searches",
    response_model=Envelope[OneShortSearchOut],
    status_code=201,
    summary="Find & Invite: start the search",
)
async def start(data: OneShortStartIn, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortSearchOut]:
    return ok(await svc.start(user, data))


@router.get(
    "/one-short/searches/{search_id}", response_model=Envelope[OneShortSearchOut], summary="Live status of a search"
)
async def status(search_id: str, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortSearchOut]:
    return ok(await svc.status(user, parse_object_id(search_id)))


@router.get(
    "/matches/{match_id}/one-short",
    response_model=Envelope[OneShortSearchOut | None],
    summary="This match's running or latest search",
)
async def for_match(match_id: str, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortSearchOut | None]:
    return ok(await svc.for_match(user, parse_object_id(match_id)))


@router.post("/one-short/searches/{search_id}/expand", response_model=Envelope[OneShortSearchOut], summary="Look wider")
async def expand(search_id: str, data: OneShortExpandIn, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortSearchOut]:
    return ok(await svc.expand(user, parse_object_id(search_id), data.radius_km))


@router.post(
    "/one-short/searches/{search_id}/extend", response_model=Envelope[OneShortSearchOut], summary="Give it more time"
)
async def extend(search_id: str, data: OneShortExtendIn, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortSearchOut]:
    return ok(await svc.extend(user, parse_object_id(search_id), data.minutes))


@router.post(
    "/one-short/searches/{search_id}/cancel",
    response_model=Envelope[OneShortSearchOut],
    summary="Stop the search; confirmed players stay",
)
async def cancel(search_id: str, user: MatchmakerDep, svc: Svc) -> Envelope[OneShortSearchOut]:
    return ok(await svc.cancel(user, parse_object_id(search_id)))


@router.get(
    "/one-short/invitations/{invitation_id}", response_model=Envelope[OneShortInviteOut], summary="Read my invitation"
)
async def my_invite(invitation_id: str, user: UserDep, svc: Svc) -> Envelope[OneShortInviteOut]:
    return ok(await svc.my_invite(user, parse_object_id(invitation_id)))


@router.post(
    "/one-short/invitations/{invitation_id}/accept",
    response_model=Envelope[OneShortInviteOut],
    summary="Take the place",
)
async def accept(invitation_id: str, user: UserDep, svc: Svc) -> Envelope[OneShortInviteOut]:
    return ok(await svc.accept(user, parse_object_id(invitation_id)))


@router.post(
    "/one-short/invitations/{invitation_id}/decline", response_model=Envelope[OneShortInviteOut], summary="Say no"
)
async def decline(invitation_id: str, user: UserDep, svc: Svc) -> Envelope[OneShortInviteOut]:
    return ok(await svc.decline(user, parse_object_id(invitation_id)))
