"""Notification fan-out: in-app (persisted), real-time (WebSocket), push (FCM adapter) and WhatsApp (opt-in).

Delivery failures of secondary channels never fail the business operation.
"""

import asyncio
from datetime import timedelta
from typing import Any

from bson import ObjectId

from app.common.enums import NotificationType
from app.common.response import PageParams
from app.common.types import utcnow
from app.core.exceptions import NotFound
from app.core.logging import get_logger
from app.infrastructure.database.mongo import Mongo
from app.infrastructure.integrations.push import PushProvider, stringify
from app.infrastructure.integrations.whatsapp import DisabledWhatsApp, WhatsAppSender
from app.infrastructure.realtime.hub import RealtimeHub

log = get_logger("notifications")


#: Types worth a WhatsApp message (player_invitation is excluded: invitations send their own detailed message).
WHATSAPP_TYPES = {
    NotificationType.TEAM_INVITATION,
    NotificationType.INVITATION_ACCEPTED,
    NotificationType.INVITATION_REJECTED,
    NotificationType.INVITATION_CANCELLED,
    NotificationType.MATCH_CONFIRMED,  # the captain put you in the squad
    NotificationType.MATCH_REMINDER,  # the day before the match
    NotificationType.MATCH_STARTING,  # an hour before, with the ground on the map
    NotificationType.MATCH_CANCELLED,
    NotificationType.MATCH_RESCHEDULED,
    NotificationType.MATCH_UPDATE,
    NotificationType.TEAM_CHALLENGE,
    NotificationType.CHALLENGE_ACCEPTED,
    NotificationType.CHALLENGE_COUNTER,
    NotificationType.CHALLENGE_CONFIRMED,
    NotificationType.CHALLENGE_REJECTED,
    NotificationType.RESULT_SUBMITTED,
    NotificationType.RESULT_CONFIRMED,
    NotificationType.RESULT_DISPUTED,
    NotificationType.PAYMENT_REMINDER,
    NotificationType.CHAT_MESSAGE,
}

#: Types whose own template opens with the notification's title ("Arjun Rao accepted") rather than the match title,
#: with the page each one links to: (key in the notification's data, page in the app).
#: challenge_confirmed and result_confirmed are left out on purpose: they go to every team member, and the approved
#: wording says "because you manage a team". They need their own template first.
_HEADLINE_PAGES: dict[NotificationType, tuple[str, str]] = {
    NotificationType.INVITATION_ACCEPTED: ("match_id", "match"),
    NotificationType.INVITATION_REJECTED: ("match_id", "match"),
    NotificationType.INVITATION_CANCELLED: ("match_id", "match"),
    NotificationType.CHAT_MESSAGE: ("invitation_id", "chat"),
    NotificationType.TEAM_INVITATION: ("team_id", "team"),
    NotificationType.TEAM_CHALLENGE: ("challenge_id", "challenge"),
    NotificationType.CHALLENGE_ACCEPTED: ("challenge_id", "challenge"),
    NotificationType.CHALLENGE_COUNTER: ("challenge_id", "challenge"),
    NotificationType.CHALLENGE_REJECTED: ("challenge_id", "challenge"),
    NotificationType.RESULT_SUBMITTED: ("fixture_id", "fixture"),
    NotificationType.RESULT_DISPUTED: ("fixture_id", "fixture"),
}
#: Sent to whole teams: always the general message, even if a template is set for them by mistake.
_NO_OWN_TEMPLATE = {NotificationType.CHALLENGE_CONFIRMED, NotificationType.RESULT_CONFIRMED}


def _one_line(text: str) -> str:
    """Template variables may not hold line breaks, tabs or runs of spaces (Meta rejects the message)."""
    return " ".join(text.split())[:900] or "-"


class NotificationService:
    def __init__(
        self, mongo: Mongo, hub: RealtimeHub, push: PushProvider, whatsapp: WhatsAppSender | None = None, link: str = ""
    ) -> None:
        self.mongo = mongo
        self.col = mongo["notifications"]
        self.hub = hub
        self.push = push
        self.whatsapp = whatsapp or DisabledWhatsApp()
        self.link = link.rstrip("/")

    async def notify(
        self,
        user_ids: list[ObjectId],
        ntype: NotificationType,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> None:
        if not user_ids:
            return
        data = {k: (str(v) if isinstance(v, ObjectId) else v) for k, v in (data or {}).items()}
        users = {
            u["_id"]: u
            async for u in self.mongo["users"].find(
                {"_id": {"$in": list(set(user_ids))}, "account_status": {"$ne": "deleted"}},
                {"notification_prefs": 1, "mobile_number": 1, "mobile_verified": 1, "verified_via": 1},
            )
        }
        now = utcnow()
        docs = []
        push_targets: list[ObjectId] = []
        wa_targets: list[str] = []
        for uid in users:
            prefs = users[uid].get("notification_prefs") or {}
            if ntype.value in (prefs.get("muted_types") or []):
                continue
            docs.append(
                {
                    "user_id": uid,
                    "type": ntype.value,
                    "title": title,
                    "body": body,
                    "data": data,
                    "read_at": None,
                    "created_at": now,
                }
            )
            if prefs.get("push", True):
                push_targets.append(uid)
            if whatsapp_updates_on(prefs) and _whatsapp_number_ok(users[uid]) and ntype in WHATSAPP_TYPES:
                wa_targets.append(users[uid]["mobile_number"])
        if not docs:
            return
        await self.col.insert_many(docs)
        try:
            await self.hub.publish(
                [str(d["user_id"]) for d in docs],
                "notification.created",
                {"type": ntype.value, "title": title, "body": body, "data": data},
            )
            if self.push.configured and push_targets:
                tokens = [d["push_token"] async for d in self.mongo["devices"].find({"user_id": {"$in": push_targets}})]
                if tokens:
                    res = await self.push.send(tokens, title, body, stringify({**data, "type": ntype.value}))
                    if res.invalid_tokens:  # DeviceNotRegistered or a non-push token: forget it
                        await self.mongo["devices"].delete_many({"push_token": {"$in": res.invalid_tokens}})
                    if res.receipts:  # Expo confirms FCM/APNs hand-off later; the scheduler checks these
                        now_r = utcnow()
                        await self.mongo["push_receipts"].insert_many(
                            [{"receipt_id": rid, "push_token": tok, "created_at": now_r} for rid, tok in res.receipts]
                        )
        except Exception as exc:  # noqa: BLE001 - secondary channels must not break the flow
            log.warning("notification.secondary_channel_failed", error=type(exc).__name__)
        if wa_targets and self.whatsapp.configured:
            await self._whatsapp(wa_targets, title, body, ntype, data)

    async def _whatsapp(
        self, numbers: list[str], title: str, body: str, ntype: NotificationType, data: dict[str, Any]
    ) -> None:
        """Opt-in WhatsApp copy. Logs only counts — never numbers or message text.

        A notification whose type has its own approved template goes out as that template
        (headline, detail, link to the right page); everything else uses the general notify template."""
        text = f"OneShort · {title}\n{body}" + (f"\nOpen OneShort: {self.link}" if self.link else "")
        kind, params = "notify", [title, body, self.link or "OneShort app"]
        try:
            own = await self._own_template_params(title, body, ntype, data)
            if own:
                kind, params = f"notify:{ntype.value}", own
            results = await asyncio.wait_for(
                asyncio.gather(*(self.whatsapp.send(n, text, params, kind) for n in numbers)),
                timeout=15,
            )
            log.info("notification.whatsapp", sent=sum(r == "sent" for r in results), total=len(results))
        except Exception as exc:  # noqa: BLE001
            log.warning("notification.whatsapp_failed", error=type(exc).__name__)

    async def _own_template_params(
        self, title: str, body: str, ntype: NotificationType, data: dict[str, Any]
    ) -> list[str] | None:
        """The three values for this type's own template, or None when the general message should go out."""
        if f"notify:{ntype.value}" not in getattr(self.whatsapp, "kinds", ()) or ntype in _NO_OWN_TEMPLATE:
            return None
        key, page = _HEADLINE_PAGES.get(ntype, ("match_id", "match"))
        ref = str(data.get(key) or "")
        if not ObjectId.is_valid(ref):
            return None
        headline = title
        if ntype not in _HEADLINE_PAGES:
            match = await self.mongo["matches"].find_one({"_id": ObjectId(ref)}, {"title": 1})
            if not match:
                return None
            headline = match.get("title") or "your match"
        # a notification may bring its own link (the ground on the map); otherwise its page in the app
        link = str(data.get("map_url") or "") or (f"{self.link}/{page}/{ref}" if self.link else "OneShort app")
        return [_one_line(headline), _one_line(body), link]

    async def emit(self, user_ids: list[ObjectId], event: str, payload: dict[str, Any]) -> None:
        """Real-time state-change event without a persisted notification."""
        try:
            await self.hub.publish([str(u) for u in user_ids], event, payload)
        except Exception as exc:  # noqa: BLE001
            log.warning("realtime.publish_failed", error=type(exc).__name__)

    async def list_for_user(
        self, user_id: ObjectId, params: PageParams, unread_only: bool
    ) -> tuple[list[dict[str, Any]], int, int]:
        q: dict[str, Any] = {"user_id": user_id}
        if unread_only:
            q["read_at"] = None
        total = await self.col.count_documents(q)
        unread = await self.col.count_documents({"user_id": user_id, "read_at": None})
        cursor = self.col.find(q).sort("created_at", -1).skip(params.skip).limit(params.page_size)
        return [d async for d in cursor], total, unread

    async def mark_read(self, user_id: ObjectId, notification_id: ObjectId) -> None:
        res = await self.col.update_one({"_id": notification_id, "user_id": user_id}, {"$set": {"read_at": utcnow()}})
        if res.matched_count == 0:
            raise NotFound("Notification not found")

    async def mark_all_read(self, user_id: ObjectId) -> int:
        res = await self.col.update_many({"user_id": user_id, "read_at": None}, {"$set": {"read_at": utcnow()}})
        return res.modified_count


async def check_push_receipts(c: Any) -> int:
    """Scheduler task: confirm Expo hand-off to FCM/APNs. DeviceNotRegistered receipts delete the token;
    other errors are logged. Receipts are checked once Expo has had time to process (15 min)."""
    get_receipts = getattr(c.push, "get_receipts", None)
    if not callable(get_receipts):
        return 0
    cutoff = utcnow() - timedelta(minutes=15)
    pending = [r async for r in c.mongo["push_receipts"].find({"created_at": {"$lt": cutoff}}).limit(300)]
    if not pending:
        return 0
    by_id = {r["receipt_id"]: r for r in pending}
    results = await get_receipts(list(by_id))
    dead: list[str] = []
    done_ids: list[str] = []
    for rid, (status, error) in results.items():
        done_ids.append(rid)
        if status == "error":
            if error == "DeviceNotRegistered":
                dead.append(by_id[rid]["push_token"])
            log.warning("push.receipt_error", error=error or "unknown")
    if dead:
        await c.mongo["devices"].delete_many({"push_token": {"$in": dead}})
    if done_ids:
        await c.mongo["push_receipts"].delete_many({"receipt_id": {"$in": done_ids}})
    return len(done_ids)


def whatsapp_updates_on(prefs: dict[str, Any] | None) -> bool:
    """WhatsApp updates are on unless the player switched them off (not choosing counts as on)."""
    return (prefs or {}).get("whatsapp") is not False


def whatsapp_contact_ok(prefs: dict[str, Any] | None) -> bool:
    """May captains open a WhatsApp chat with this player? Only an explicit yes counts (never a default)."""
    p = prefs or {}
    choice = p.get("whatsapp_contact")
    return choice is True if choice is not None else p.get("whatsapp") is True


UNPROVEN_SIGNUPS = ("email", "captain_invite")  # self-typed numbers, not yet proven by SMS


def _whatsapp_number_ok(u: dict[str, Any]) -> bool:
    """A number someone typed in at email or invite-link sign-up isn't proven: never message it until an SMS code
    verifies it. Captain-added players (no verified_via) keep getting their invites."""
    if not u.get("mobile_number"):
        return False
    return bool(u.get("mobile_verified")) or u.get("verified_via") not in UNPROVEN_SIGNUPS
