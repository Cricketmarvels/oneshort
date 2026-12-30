from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.api.dependencies import AdminDep, ContainerDep, OptionalUserDep
from app.common.response import ERROR_RESPONSES, Envelope, ok
from app.common.types import AwareDatetime, parse_object_id
from app.modules.presence.schemas import (
    ActiveIn,
    ActiveOut,
    BulkInvitesOut,
    InviteIn,
    InviteOut,
    InviteResolveOut,
    OpenEventOut,
    OpenIn,
    OpenOut,
    PresenceStats,
    PushSubscriptionIn,
    VapidOut,
)
from app.modules.presence.service import PresenceService, place_of

router = APIRouter(prefix="/presence", tags=["Presence"], responses=ERROR_RESPONSES)
admin_router = APIRouter(prefix="/admin", tags=["Admin presence"], responses=ERROR_RESPONSES)


def service(c: ContainerDep) -> PresenceService:
    return PresenceService(c)


Svc = Annotated[PresenceService, Depends(service)]


@router.post("/open", response_model=Envelope[OpenOut], summary="Record that this device opened OneShort")
async def record_open(
    data: OpenIn, user: OptionalUserDep, svc: Svc, request: Request, c: ContainerDep
) -> Envelope[OpenOut]:
    return ok(await svc.record_open(user, data, place_of(request.headers, c.settings.trust_forwarded_for)))


@router.post("/active", response_model=Envelope[ActiveOut], summary="Add time on screen to this device's visit")
async def record_active(data: ActiveIn, svc: Svc) -> Envelope[ActiveOut]:
    return ok(await svc.record_active(data))


@router.get("/invite/{token}", response_model=Envelope[InviteResolveOut], summary="Who a personal link is for")
async def resolve_invite(token: str, svc: Svc) -> Envelope[InviteResolveOut]:
    return ok(await svc.resolve_invite(token))


@admin_router.get("/presence/recent", response_model=Envelope[list[OpenEventOut]], summary="Latest app opens")
async def recent(
    _: AdminDep,
    svc: Svc,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    before: Annotated[AwareDatetime | None, Query()] = None,
) -> Envelope[list[OpenEventOut]]:
    return ok(await svc.recent(limit, before))


@admin_router.get("/presence/stats", response_model=Envelope[PresenceStats], summary="Opens today and this week")
async def stats(_: AdminDep, svc: Svc) -> Envelope[PresenceStats]:
    return ok(await svc.stats())


@admin_router.get("/invites", response_model=Envelope[list[InviteOut]], summary="Personal links")
async def list_invites(_: AdminDep, svc: Svc, include_revoked: bool = False) -> Envelope[list[InviteOut]]:
    return ok(await svc.list_invites(include_revoked))


@admin_router.post("/invites", status_code=201, response_model=Envelope[InviteOut], summary="Create a personal link")
async def create_invite(data: InviteIn, admin: AdminDep, svc: Svc) -> Envelope[InviteOut]:
    return ok(await svc.create_invite(admin, data))


@admin_router.post(
    "/invites/from-accounts", response_model=Envelope[BulkInvitesOut], summary="A personal link for every account"
)
async def bulk_invites(admin: AdminDep, svc: Svc) -> Envelope[BulkInvitesOut]:
    return ok(await svc.bulk_from_users(admin))


@admin_router.post("/invites/{invite_id}/revoke", response_model=Envelope[InviteOut], summary="Revoke a link")
async def revoke_invite(invite_id: str, admin: AdminDep, svc: Svc) -> Envelope[InviteOut]:
    return ok(await svc.revoke_invite(admin, parse_object_id(invite_id, field="invite", not_found=True)))


@admin_router.get("/presence/push/vapid", response_model=Envelope[VapidOut], summary="Web Push public key")
async def vapid(_: AdminDep, c: ContainerDep) -> Envelope[VapidOut]:
    return ok(VapidOut(public_key=c.settings.vapid_public_key if c.settings.vapid_private_key else None))


@admin_router.post("/presence/push/subscriptions", response_model=Envelope[int], summary="Get pushes on this device")
async def subscribe(data: PushSubscriptionIn, admin: AdminDep, svc: Svc) -> Envelope[int]:
    return ok(await svc.subscribe_push(admin, data))


@admin_router.delete("/presence/push/subscriptions", status_code=204, summary="Stop pushes on this device")
async def unsubscribe(endpoint: str, admin: AdminDep, svc: Svc) -> None:
    await svc.unsubscribe_push(admin, endpoint)


__all__ = ["admin_router", "datetime", "router"]
