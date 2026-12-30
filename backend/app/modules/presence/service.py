"""Who opened OneShort, and telling the admin about it.

Personal links (``/i/<token>``) name a person before they ever log in, like a printed invitation addressed to them.
Every app open posts one event; the admin panel shows a live feed (``presence.opened`` on the realtime hub), the
admin's installed PWA can get a Web Push, and, when switched on in settings, a WhatsApp message goes to the admin
number with a per-person hourly throttle and quiet hours so a busy evening does not become fifty messages.

Privacy: the event records who and when, the page path, whether the app was installed, the approximate city the
request came from and how long the app stayed on screen. The city is the hosting platform's own city-level lookup
(``place_of``); the IP address itself, the user agent string and coordinates are never stored here.
"""

import asyncio
import json
import re
import secrets
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Any, Literal
from urllib.parse import unquote
from zoneinfo import ZoneInfo

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.api.dependencies import CurrentUser
from app.common.enums import Role
from app.common.types import utcnow
from app.core.container import Container
from app.core.exceptions import Conflict, NotFound, RateLimited
from app.core.logging import get_logger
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
)

log = get_logger("presence")

DEDUPE = timedelta(minutes=10)  # one open per device per 10 minutes counts
ONLINE = timedelta(minutes=5)
WHATSAPP_THROTTLE = timedelta(hours=1)  # per person
IST = ZoneInfo("Asia/Kolkata")
ANON = "Someone new"
# Time on screen. The app reports about once a minute while it is visible; nothing the device says is taken on
# trust: one report adds at most MAX_BEAT, a visit can never hold more time than has passed since it began, and
# never more than MAX_VISIT.
VISIT = timedelta(hours=6)  # reports are added to the device's latest open, if it is this recent
MAX_BEAT = 120
MAX_VISIT = 6 * 3600
SLACK = 30


@dataclass(frozen=True)
class Place:
    """Where a request came from, to the nearest city. Never an address or a coordinate."""

    city: str | None
    region: str | None
    country: str | None


_CODE = re.compile(r"^[A-Z0-9]{1,3}$")
_CITY = re.compile(r"^[^\W\d_][\w .,'()\-]{0,79}$")


def place_of(headers: Mapping[str, str], trusted: bool) -> Place | None:
    """The city-level lookup the hosting platform attaches to each request (Vercel's ``x-vercel-ip-*`` headers).

    Only read where the platform in front of the API overwrites these headers (``TRUST_FORWARDED_FOR``); anywhere
    else a caller could type them in, so they are ignored. Values that do not look like a place are dropped.
    """
    if not trusted:
        return None
    city = unquote(headers.get("x-vercel-ip-city", "")).strip()
    region = headers.get("x-vercel-ip-country-region", "").strip().upper()
    country = headers.get("x-vercel-ip-country", "").strip().upper()
    place = Place(
        city=city if _CITY.match(city) else None,
        region=region if _CODE.match(region) else None,
        country=country if len(country) == 2 and country.isalpha() else None,
    )
    return place if place.city or place.country else None


def place_label(d: Mapping[str, Any]) -> str | None:
    """'Noida, UP' in India, 'Ashburn, US' elsewhere, or just the country when the city is not known."""
    city, region, country = d.get("city"), d.get("region"), d.get("country")
    if city:
        tail = region if country == "IN" and region else country
        return f"{city}, {tail}" if tail else str(city)
    return str(country) if country else None


class PresenceService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.opens = c.mongo["app_opens"]
        self.invites = c.mongo["invite_links"]
        self.subs = c.mongo["admin_push_subscriptions"]

    # ------------------------------------------------------------------ public
    async def resolve_invite(self, token: str) -> InviteResolveOut:
        d = await self.invites.find_one({"token": token, "revoked_at": None})
        if not d:
            raise NotFound("This link isn't valid any more", code="INVITE_NOT_FOUND")
        return InviteResolveOut(name=d["name"], greeting=d.get("greeting"))

    async def record_open(self, user: CurrentUser | None, data: OpenIn, place: Place | None = None) -> OpenOut:
        if not await self.c.limiter.allow(f"presence:{data.device_id}", 30, 3600):
            raise RateLimited("Too many opens from this device", code="RATE_LIMITED")
        now = utcnow()
        recent = await self.opens.find_one(
            {"device_id": data.device_id, "at": {"$gte": now - DEDUPE}}, sort=[("at", -1)]
        )
        if recent:
            # The first open of a visit arrives before the person signs up or logs in. Once we know who they are,
            # name that same entry instead of leaving it as "Someone new" (or adding a second one).
            if user is not None and recent.get("user_id") != user.id:
                named: dict[str, Any] = {"name": user.full_name, "kind": "user", "user_id": user.id}
                if place and not recent.get("city") and not recent.get("country"):
                    named |= {"city": place.city, "region": place.region, "country": place.country}
                await self.opens.update_one({"_id": recent["_id"]}, {"$set": named})
                await self._alert({**recent, **named})
                return OpenOut(recorded=True, name=user.full_name)
            return OpenOut(recorded=False, name=recent.get("name"))

        invite = await self.invites.find_one({"token": data.token, "revoked_at": None}) if data.token else None
        if user is not None:
            name, kind = user.full_name, "user"
        elif invite is not None:
            name, kind = invite["name"], "invite"
        else:
            name, kind = ANON, "anonymous"
        doc: dict[str, Any] = {
            "at": now,
            "name": name,
            "kind": kind,
            "user_id": user.id if user else (invite or {}).get("user_id"),
            "invite_id": invite["_id"] if invite else None,
            "device_id": data.device_id,
            "path": data.path,
            "standalone": data.standalone,
            "tz": data.tz,
            "city": place.city if place else None,
            "region": place.region if place else None,
            "country": place.country if place else None,
            "active_seconds": 0,
        }
        res = await self.opens.insert_one(doc)
        doc["_id"] = res.inserted_id
        if invite is not None:
            await self.invites.update_one(
                {"_id": invite["_id"]}, {"$inc": {"opens": 1}, "$set": {"last_opened_at": now}}
            )
        await self._alert(doc)
        return OpenOut(recorded=True, name=name)

    async def record_active(self, data: ActiveIn) -> ActiveOut:
        """Add time on screen to this device's current visit. Best effort: an unknown device adds nothing."""
        if not await self.c.limiter.allow(f"presence-active:{data.device_id}", 180, 3600):
            raise RateLimited("Too many reports from this device", code="RATE_LIMITED")
        now = utcnow()
        visit = await self.opens.find_one(
            {"device_id": data.device_id, "at": {"$gte": now - VISIT}},
            {"at": 1, "active_seconds": 1},
            sort=[("at", -1)],
        )
        if not visit:
            return ActiveOut(counted=0)
        have = int(visit.get("active_seconds") or 0)
        elapsed = int((now - visit["at"]).total_seconds()) + SLACK
        add = max(0, min(data.seconds, MAX_BEAT, elapsed - have, MAX_VISIT - have))
        if add:
            await self.opens.update_one(
                {"_id": visit["_id"]}, {"$inc": {"active_seconds": add}, "$set": {"last_active_at": now}}
            )
        return ActiveOut(counted=add)

    # ------------------------------------------------------------------ alerts
    async def _alert(self, doc: dict[str, Any]) -> None:
        event = _event(doc)
        payload = json.loads(event.model_dump_json())
        try:
            admins = [str(a["_id"]) async for a in self.c.mongo["users"].find({"roles": Role.ADMIN.value}, {"_id": 1})]
            if admins:
                await self.c.hub.publish(admins, "presence.opened", payload)
        except Exception as exc:  # noqa: BLE001 - alerts never break the open
            log.warning("presence.realtime_failed", error=type(exc).__name__)
        await self._web_push(event)
        await self._whatsapp(event)

    async def _web_push(self, event: OpenEventOut) -> None:
        s = self.c.settings
        if not (s.vapid_private_key and s.vapid_public_key):
            return
        subs = [d async for d in self.subs.find({})]
        if not subs:
            return
        from pywebpush import WebPushException, webpush  # imported lazily: only admins with push ever need it

        body = json.dumps(
            {
                "title": f"{event.name} opened OneShort",
                "body": _when(event.at),
                "url": "/admin/presence",
                "tag": "presence",
            }
        )
        claims = {"sub": s.vapid_subject}
        gone: list[Any] = []

        def send(sub: dict[str, Any]) -> None:
            try:
                webpush(
                    {"endpoint": sub["endpoint"], "keys": sub["keys"]},
                    body,
                    vapid_private_key=s.vapid_private_key,
                    vapid_claims=dict(claims),
                    ttl=600,
                )
            except WebPushException as exc:
                status = getattr(exc.response, "status_code", None)
                if status in (404, 410):
                    gone.append(sub["_id"])
                else:
                    log.warning("presence.push_failed", status=status)

        try:
            await asyncio.wait_for(asyncio.gather(*(asyncio.to_thread(send, sub) for sub in subs)), timeout=15)
        except Exception as exc:  # noqa: BLE001
            log.warning("presence.push_failed", error=type(exc).__name__)
        if gone:
            await self.subs.delete_many({"_id": {"$in": gone}})

    async def _whatsapp(self, event: OpenEventOut) -> None:
        s = self.c.settings
        if s.admin_open_alerts != "whatsapp" or not s.admin_alert_whatsapp_number or not self.c.whatsapp.configured:
            return
        local = event.at.astimezone(IST).time()
        if local >= time(23, 0) or local < time(7, 0):
            return  # quiet hours
        key = f"presence-wa:{event.name.lower()}"
        if not await self.c.limiter.allow(key, 1, WHATSAPP_THROTTLE.total_seconds()):
            return
        title = f"{event.name} opened OneShort"
        body = _when(event.at)
        link = (s.app_base_url or s.web_base_url or "").rstrip("/") + "/admin/presence"
        try:
            status = await asyncio.wait_for(
                self.c.whatsapp.send(
                    s.admin_alert_whatsapp_number, f"OneShort · {title}\n{body}\n{link}", [title, body, link], "notify"
                ),
                timeout=15,
            )
            log.info("presence.whatsapp", status=status)
        except Exception as exc:  # noqa: BLE001
            log.warning("presence.whatsapp_failed", error=type(exc).__name__)

    # ------------------------------------------------------------------ admin
    async def recent(self, limit: int, before: datetime | None) -> list[OpenEventOut]:
        q: dict[str, Any] = {"at": {"$lt": before}} if before else {}
        return [_event(d) async for d in self.opens.find(q).sort("at", -1).limit(limit)]

    async def stats(self) -> PresenceStats:
        now = utcnow()
        day_start = datetime.combine(now.astimezone(IST).date(), time.min, tzinfo=IST)
        week_start = day_start - timedelta(days=6)

        async def people(since: datetime) -> int:
            return len(await self.opens.distinct("name", {"at": {"$gte": since}}))

        return PresenceStats(
            online_now=await people(now - ONLINE),
            today=await self.opens.count_documents({"at": {"$gte": day_start}}),
            today_people=await people(day_start),
            week=await self.opens.count_documents({"at": {"$gte": week_start}}),
            week_people=await people(week_start),
            alerts=self.c.settings.admin_open_alerts,
            push_subscriptions=await self.subs.count_documents({}),
        )

    async def list_invites(self, include_revoked: bool) -> list[InviteOut]:
        q: dict[str, Any] = {} if include_revoked else {"revoked_at": None}
        return [self._invite_out(d) async for d in self.invites.find(q).sort("created_at", -1).limit(500)]

    async def create_invite(self, admin: CurrentUser, data: InviteIn) -> InviteOut:
        user_id = ObjectId(data.user_id) if data.user_id and ObjectId.is_valid(data.user_id) else None
        if user_id and not await self.c.mongo["users"].find_one({"_id": user_id}, {"_id": 1}):
            raise NotFound("No account with that id", code="USER_NOT_FOUND")
        doc = self._new_invite(data.name, data.greeting, user_id, admin.id)
        await self.invites.insert_one(doc)
        await self.c.audit.log(
            actor_id=admin.id,
            action="invite_link.created",
            entity_type="invite_link",
            entity_id=doc["_id"],
            new_value={"name": data.name},
        )
        return self._invite_out(doc)

    async def bulk_from_users(self, admin: CurrentUser) -> BulkInvitesOut:
        """One personal link for every existing account that has none yet."""
        created = existing = 0
        async for u in self.c.mongo["users"].find({"account_status": {"$ne": "deleted"}}, {"_id": 1, "full_name": 1}):
            if await self.invites.find_one({"user_id": u["_id"], "revoked_at": None}, {"_id": 1}):
                existing += 1
                continue
            try:
                await self.invites.insert_one(
                    self._new_invite(u.get("full_name") or "Player", None, u["_id"], admin.id)
                )
                created += 1
            except DuplicateKeyError:
                existing += 1
        await self.c.audit.log(
            actor_id=admin.id,
            action="invite_link.bulk_created",
            entity_type="invite_link",
            entity_id=admin.id,
            new_value={"created": created},
        )
        return BulkInvitesOut(created=created, existing=existing)

    async def revoke_invite(self, admin: CurrentUser, invite_id: ObjectId) -> InviteOut:
        d = await self.invites.find_one_and_update(
            {"_id": invite_id, "revoked_at": None},
            {"$set": {"revoked_at": utcnow()}},
            return_document=ReturnDocument.AFTER,
        )
        if not d:
            raise Conflict("This link is already revoked or doesn't exist", code="INVITE_GONE")
        await self.c.audit.log(
            actor_id=admin.id, action="invite_link.revoked", entity_type="invite_link", entity_id=invite_id
        )
        return self._invite_out(d)

    async def subscribe_push(self, admin: CurrentUser, data: PushSubscriptionIn) -> int:
        await self.subs.update_one(
            {"endpoint": data.endpoint},
            {
                "$set": {"user_id": admin.id, "keys": data.keys, "updated_at": utcnow()},
                "$setOnInsert": {"created_at": utcnow()},
            },
            upsert=True,
        )
        return await self.subs.count_documents({})

    async def unsubscribe_push(self, admin: CurrentUser, endpoint: str) -> None:
        await self.subs.delete_one({"endpoint": endpoint, "user_id": admin.id})

    # ------------------------------------------------------------------ helpers
    def _new_invite(self, name: str, greeting: str | None, user_id: ObjectId | None, by: ObjectId) -> dict[str, Any]:
        return {
            "_id": ObjectId(),
            "token": secrets.token_urlsafe(16),
            "name": name,
            "greeting": greeting,
            "user_id": user_id,
            "created_by": by,
            "created_at": utcnow(),
            "revoked_at": None,
            "opens": 0,
            "last_opened_at": None,
        }

    def _invite_out(self, d: dict[str, Any]) -> InviteOut:
        base = (self.c.settings.app_base_url or self.c.settings.web_base_url or "").rstrip("/")
        return InviteOut(
            id=str(d["_id"]),
            token=d["token"],
            url=f"{base}/i/{d['token']}",
            name=d["name"],
            greeting=d.get("greeting"),
            user_id=str(d["user_id"]) if d.get("user_id") else None,
            opens=d.get("opens", 0),
            last_opened_at=d.get("last_opened_at"),
            created_at=d["created_at"],
            revoked_at=d.get("revoked_at"),
        )


def _event(d: dict[str, Any]) -> OpenEventOut:
    kind: Literal["user", "invite", "anonymous"] = d.get("kind", "anonymous")
    return OpenEventOut(
        id=str(d["_id"]),
        at=d["at"],
        name=d["name"],
        kind=kind,
        user_id=str(d["user_id"]) if d.get("user_id") else None,
        invite_id=str(d["invite_id"]) if d.get("invite_id") else None,
        path=d.get("path", "/"),
        standalone=bool(d.get("standalone")),
        tz=d.get("tz"),
        place=place_label(d),
        active_seconds=int(d.get("active_seconds") or 0),
    )


def _when(at: datetime) -> str:
    return at.astimezone(IST).strftime("%a %-d %b, %-I:%M %p IST")
