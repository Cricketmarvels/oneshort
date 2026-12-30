"""Manual payment tracking (MVP). No payment gateway.

Players pay captains directly (cash, UPI, PhonePe, GPay, Paytm, bank transfer). The app
records the status the captain confirms. Every change is authorised, timestamped,
appended to the record's history, written to the audit log (same transaction),
pushed in real time and notified to the player.

``PaymentProvider`` marks the seam for a future "App Pro" gateway integration.
"""

import math
import secrets
from datetime import timedelta
from typing import Any, Protocol
from urllib.parse import quote
from zoneinfo import ZoneInfo

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession

from app.api.dependencies import CurrentUser
from app.common.enums import MatchStatus, NotificationType, PaymentStatus, SettlementStatus
from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.exceptions import BusinessRuleViolation, Conflict, Forbidden, NotFound
from app.modules.matches.service import match_when
from app.modules.settlements import money
from app.modules.settlements.context import FeeAccess
from app.modules.settlements.message import (
    FeeLine,
    FeeMessage,
    OtherDue,
    UnpaidLine,
    UnpaidMessage,
    compose,
    compose_unpaid,
)
from app.modules.settlements.schemas import (
    CaptainDashboardOut,
    CarriedDueOut,
    DiscussionOut,
    FeeDueOut,
    FeeSummaryOut,
    MonthSpendOut,
    MonthTeamSpendOut,
    PaymentRecordOut,
    PlayerDashboardOut,
    ReceiptOut,
    RemindAllOut,
    ShareOut,
    SpendOut,
    StatusChange,
    TeamSpendOut,
)
from app.modules.settlements.service import SettlementService
from app.modules.teams.policy import can_manage_match
from app.modules.users.schemas import public_user

P = PaymentStatus
IST = ZoneInfo("Asia/Kolkata")
REMIND_ALL_COOLDOWN = timedelta(hours=1)


class PaymentProvider(Protocol):
    """Future App Pro seam (online payments). Not implemented in the MVP by design."""

    async def initiate(self, record_id: ObjectId, amount_paise: int) -> str: ...


def _short_day(dt: Any) -> str:
    return ensure_utc(dt).astimezone(IST).strftime("%-d %b")


def _plain(extra: dict[str, Any] | None) -> dict[str, Any]:
    """Audit copy of a change: field names with array positions in them are left out."""
    return {k: v for k, v in (extra or {}).items() if "$[" not in k}


def rupees(paise: int) -> str:
    r, p = divmod(paise, 100)
    return f"₹{r:,}" + (f".{p:02d}" if p else "")


#: Allowed manual transitions: (from, to) → who may perform it.
MANAGER_TRANSITIONS = {
    (P.PENDING, P.PAID),
    (P.DISPUTED, P.PAID),
    (P.PENDING, P.EXEMPTED),
    (P.DISPUTED, P.EXEMPTED),
}


METHOD_LABEL = {
    "upi": "UPI",
    "gpay": "GPay",
    "phonepe": "PhonePe",
    "paytm": "Paytm",
    "cash": "cash",
    "bank_transfer": "bank transfer",
}


class PaymentService:
    def __init__(self, c: Container) -> None:
        self.c = c
        self.records = c.mongo["payment_records"]
        self.access = FeeAccess(c)
        self.settlements = SettlementService(c)

    # ------------------------------------------------------------ helpers
    async def _record(self, settlement_id: ObjectId, player_id: ObjectId) -> dict[str, Any]:
        r = await self.records.find_one({"settlement_id": settlement_id, "player_id": player_id})
        if not r:
            raise NotFound("Payment record not found")
        return r

    async def _is_manager(self, record: dict[str, Any], user: CurrentUser) -> bool:
        match, team = await self.access.load(record["match_id"])
        return can_manage_match(match, team, user.id)

    async def _ensure_current(self, settlement_id: ObjectId) -> dict[str, Any]:
        st = await self.c.mongo["settlements"].find_one({"_id": settlement_id})
        if not st:
            raise NotFound("Settlement not found")
        if st["settlement_status"] != SettlementStatus.PUBLISHED:
            raise BusinessRuleViolation(
                "Payments can only be updated on the current published settlement", code="SETTLEMENT_NOT_CURRENT"
            )
        return st

    async def _change(
        self,
        user: CurrentUser,
        record: dict[str, Any],
        target: P,
        reason: str | None,
        extra: dict[str, Any] | None = None,
        action: str | None = None,
        *,
        inc: dict[str, int] | None = None,
        push: dict[str, Any] | None = None,
        array_filters: list[dict[str, Any]] | None = None,
        log: str | None = None,
    ) -> dict[str, Any]:
        """One guarded change to a fee record, with its history line and audit entry in the same transaction.

        It only applies if the record still looks the way the caller read it (same status, same amount received) and
        its split has not been replaced by a revision: two taps, or two captains, can never both land."""
        now = utcnow()
        prev = record["status"]
        why = log if log is not None else reason

        async def txn(s: AsyncClientSession) -> None:
            res = await self.records.update_one(
                {
                    "_id": record["_id"],
                    "status": prev,
                    "credited_paise": record.get("credited_paise", 0),
                    "closed": {"$ne": True},
                },
                {
                    "$set": {
                        "status": target.value,
                        "updated_by": user.id,
                        "updated_at": now,
                        **({"remarks": reason} if reason is not None else {}),
                        **(extra or {}),
                    },
                    **({"$inc": inc} if inc else {}),
                    "$push": {
                        "status_history": {"from": prev, "to": target.value, "by": user.id, "at": now, "reason": why},
                        **(push or {}),
                    },
                },
                array_filters=array_filters,
                session=s,
            )
            if res.modified_count == 0:
                raise Conflict("Payment status changed concurrently, please refresh", code="CONCURRENT_UPDATE")
            await self.c.audit.log(
                actor_id=user.id,
                action=action or f"payment.{target.value}",
                entity_type="payment_record",
                entity_id=record["_id"],
                previous_value={"status": prev},
                new_value={"status": target.value, "reason": why, **(inc or {}), **_plain(extra)},
                request_id=user.request_id,
                session=s,
            )

        await self.c.mongo.transaction(txn)
        updated = await self.records.find_one({"_id": record["_id"]})
        assert updated is not None
        await self.c.notifications.emit(
            [record["player_id"], record["captain_id"]],
            "payment.updated",
            {
                "settlement_id": str(record["settlement_id"]),
                "player_id": str(record["player_id"]),
                "status": target.value,
            },
        )
        return updated

    # ------------------------------------------------------------ captain actions
    async def mark(
        self,
        user: CurrentUser,
        settlement_id: ObjectId,
        player_id: ObjectId,
        target: P,
        remarks: str | None,
        method: str | None = None,
    ) -> PaymentRecordOut:
        await self._ensure_current(settlement_id)
        rec = await self._record(settlement_id, player_id)
        if not await self._is_manager(rec, user):
            raise Forbidden("Only the captain or a team admin can update payment status", code="NOT_MATCH_MANAGER")
        if (P(rec["status"]), target) not in MANAGER_TRANSITIONS:
            raise BusinessRuleViolation(
                f"Cannot mark a '{rec['status']}' payment as '{target.value}'. Use correction with a reason.",
                code="INVALID_PAYMENT_TRANSITION",
            )
        if target == P.PAID:
            return await self.receive(user, settlement_id, player_id, None, method, remarks, None)
        updated = await self._change(user, rec, target, remarks)
        match, _ = await self.access.load(rec["match_id"])
        await self.c.notifications.notify(
            [player_id],
            NotificationType.PAYMENT_STATUS_CHANGED,
            "You're exempted",
            f"No contribution needed for {match.get('title', 'the match')}.",
            {"settlement_id": settlement_id, "match_id": rec["match_id"]},
        )
        return await self._out(updated, viewer=user.id)

    async def receive(
        self,
        user: CurrentUser,
        settlement_id: ObjectId,
        player_id: ObjectId,
        amount_paise: int | None,
        method: str | None,
        remarks: str | None,
        request_id: str | None,
    ) -> PaymentRecordOut:
        """The captain says money came in. Everything still owed (the default) marks the fee paid; less than that is
        a part payment: the fee stays unpaid with the rest still to pay. More than is owed is refused, never
        dropped. Each amount is kept as its own receipt. The same ``request_id`` twice records once."""
        await self._ensure_current(settlement_id)
        rec = await self._record(settlement_id, player_id)
        if not await self._is_manager(rec, user):
            raise Forbidden("Only the captain or a team admin can update payment status", code="NOT_MATCH_MANAGER")
        if request_id and request_id in (rec.get("request_ids") or []):
            return await self._out(rec, viewer=user.id)  # the same tap, sent twice
        if (P(rec["status"]), P.PAID) not in MANAGER_TRANSITIONS:
            raise BusinessRuleViolation(
                "This payment has already been recorded."
                if rec["status"] == P.PAID
                else f"Cannot mark a '{rec['status']}' payment as 'paid'. Use correction with a reason.",
                code="INVALID_PAYMENT_TRANSITION",
            )
        owed = money.balance(rec)
        amount = owed if amount_paise is None else amount_paise
        if amount > owed:
            raise BusinessRuleViolation(
                f"That is more than the {rupees(owed)} still to pay. Record {rupees(owed)}, or edit player shares "
                "first if the fee changed.",
                code="MORE_THAN_OWED",
            )
        full = amount == owed
        now = utcnow()
        receipt = {
            "id": secrets.token_hex(8),
            "amount_paise": amount,
            "method": method,
            "note": remarks,
            "by": user.id,
            "at": now,
            "full": full,
            "taken_back_at": None,
        }
        push: dict[str, Any] = {"receipts": receipt}
        if request_id:
            push["request_ids"] = request_id
        match, _ = await self.access.load(rec["match_id"])
        title = match.get("title", "the match")
        how = f" by {METHOD_LABEL.get(str(method), str(method))}" if method else ""
        if full:
            extra: dict[str, Any] = {"method": method, "paid_claim": None}
            if rec.get("dispute"):
                extra["dispute.resolved_at"] = now
                extra["dispute.resolution"] = "marked_paid"
            updated = await self._change(
                user, rec, P.PAID, remarks, extra, push=push, log=remarks or f"Received {rupees(amount)}{how}"
            )
            await self.c.notifications.notify(
                [player_id],
                NotificationType.PAYMENT_MARKED_PAID,
                "Payment recorded",
                f"Your captain marked {rupees(rec['amount_paise'])} as paid for {title}.",
                {"settlement_id": settlement_id, "match_id": rec["match_id"]},
            )
        else:
            updated = await self._change(
                user,
                rec,
                P(rec["status"]),
                None,
                {"paid_claim": None},
                "payment.part_received",
                inc={"credited_paise": amount},
                push=push,
                log=f"Received {rupees(amount)}{how}" + (f": {remarks}" if remarks else ""),
            )
            await self.c.notifications.notify(
                [player_id],
                NotificationType.PAYMENT_STATUS_CHANGED,
                "Part payment recorded",
                f"Your captain recorded {rupees(amount)} for {title}. {rupees(owed - amount)} left to pay.",
                {"settlement_id": settlement_id, "match_id": rec["match_id"]},
            )
        return await self._out(updated, viewer=user.id)

    async def take_back(
        self, user: CurrentUser, settlement_id: ObjectId, player_id: ObjectId, receipt_id: str, reason: str
    ) -> PaymentRecordOut:
        """A part payment recorded by mistake: the receipt stays in the history, marked taken back, and the amount
        goes back onto what the player still has to pay."""
        await self._ensure_current(settlement_id)
        rec = await self._record(settlement_id, player_id)
        if not await self._is_manager(rec, user):
            raise Forbidden("Only the captain or a team admin can correct payment status", code="NOT_MATCH_MANAGER")
        receipt = next((x for x in rec.get("receipts") or [] if x["id"] == receipt_id), None)
        if not receipt:
            raise NotFound("Payment not found")
        if receipt.get("taken_back_at"):
            raise BusinessRuleViolation("This payment was already corrected.", code="NO_CHANGE")
        if receipt.get("full") or rec["status"] not in (P.PENDING, P.DISPUTED):
            raise BusinessRuleViolation(
                "This fee is marked paid. Correct it to unpaid first.", code="INVALID_PAYMENT_TRANSITION"
            )
        now = utcnow()
        updated = await self._change(
            user,
            rec,
            P(rec["status"]),
            None,
            {
                "receipts.$[x].taken_back_at": now,
                "receipts.$[x].taken_back_by": user.id,
                "receipts.$[x].taken_back_reason": reason,
            },
            "payment.receipt_taken_back",
            inc={"credited_paise": -int(receipt["amount_paise"])},
            array_filters=[{"x.id": receipt_id}],
            log=f"Took back {rupees(int(receipt['amount_paise']))}: {reason}",
        )
        match, _ = await self.access.load(rec["match_id"])
        await self.c.notifications.notify(
            [player_id],
            NotificationType.PAYMENT_STATUS_CHANGED,
            "Payment corrected",
            f"{match.get('title', 'Match')}: {rupees(int(receipt['amount_paise']))} was recorded by mistake and has "
            f"been removed. Reason: {reason}",
            {"settlement_id": settlement_id, "match_id": rec["match_id"]},
        )
        return await self._out(updated, viewer=user.id)

    async def correct(
        self, user: CurrentUser, settlement_id: ObjectId, player_id: ObjectId, target: P, reason: str
    ) -> PaymentRecordOut:
        """Fix an incorrectly recorded status. Any status → any other, but always with a reason."""
        await self._ensure_current(settlement_id)
        rec = await self._record(settlement_id, player_id)
        if not await self._is_manager(rec, user):
            raise Forbidden("Only the captain or a team admin can correct payment status", code="NOT_MATCH_MANAGER")
        if rec["status"] == target.value:
            raise BusinessRuleViolation("Status is already set", code="NO_CHANGE")
        if rec["status"] == P.CARRIED:
            raise BusinessRuleViolation(
                "This fee was added to a later match's fee. Update it there, or revise that split to remove it.",
                code="FEE_CARRIED_FORWARD",
            )
        if target == P.DISPUTED:
            raise BusinessRuleViolation("Only the player can raise a dispute", code="INVALID_PAYMENT_TRANSITION")
        extra: dict[str, Any] = {}
        filters = None
        if rec["status"] == P.PAID and any(
            x.get("full") and not x.get("taken_back_at") for x in rec.get("receipts") or []
        ):
            # the payment that settled it stays on record, marked taken back
            now = utcnow()
            extra = {
                "receipts.$[x].taken_back_at": now,
                "receipts.$[x].taken_back_by": user.id,
                "receipts.$[x].taken_back_reason": reason,
            }
            filters = [{"x.full": True, "x.taken_back_at": None}]
        updated = await self._change(
            user, rec, target, reason, extra, action="payment.corrected", array_filters=filters
        )
        await self.c.notifications.notify(
            [player_id],
            NotificationType.PAYMENT_STATUS_CHANGED,
            "Payment status corrected",
            f"Status changed from {rec['status']} to {target.value}: {reason}",
            {"settlement_id": settlement_id, "match_id": rec["match_id"]},
        )
        return await self._out(updated, viewer=user.id)

    # ------------------------------------------------------------ player actions
    async def dispute(
        self, user: CurrentUser, settlement_id: ObjectId, player_id: ObjectId, reason: str
    ) -> PaymentRecordOut:
        if player_id != user.id:
            raise Forbidden("You can only dispute your own payment record", code="NOT_OWN_RECORD")
        await self._ensure_current(settlement_id)
        rec = await self._record(settlement_id, player_id)
        if rec["status"] not in (P.PENDING, P.PAID):
            raise BusinessRuleViolation("This payment cannot be disputed", code="INVALID_PAYMENT_TRANSITION")
        updated = await self._change(
            user,
            rec,
            P.DISPUTED,
            reason,
            {
                "dispute": {
                    "reason": reason,
                    "raised_at": utcnow(),
                    "resolved_at": None,
                    "previous_status": rec["status"],
                }
            },
        )
        match, team = await self.access.load(rec["match_id"])
        managers = list({rec["captain_id"], *((team or {}).get("admin_ids") or [])})
        await self.c.notifications.notify(
            managers,
            NotificationType.PAYMENT_DISPUTE,
            f"Payment dispute from {user.full_name}",
            f"{match.get('title', 'Match')}: {reason}",
            {"settlement_id": settlement_id, "match_id": rec["match_id"]},
        )
        return await self._out(updated)

    async def claim_paid(
        self, user: CurrentUser, settlement_id: ObjectId, method: str | None, note: str | None
    ) -> PaymentRecordOut:
        """ "I've paid": the player's own record stays pending until the captain confirms it, but the captain is
        told straight away (and sees it on the fee page). Repeating it within an hour does not notify again."""
        await self._ensure_current(settlement_id)
        rec = await self._record(settlement_id, user.id)
        if rec["status"] not in (P.PENDING, P.DISPUTED):
            raise BusinessRuleViolation("This fee is already settled", code="ALREADY_SETTLED")
        now = utcnow()
        before = (rec.get("paid_claim") or {}).get("at")
        await self.records.update_one(
            {"_id": rec["_id"], "status": rec["status"], "closed": {"$ne": True}},
            {"$set": {"paid_claim": {"at": now, "method": method, "note": note}, "updated_at": now}},
        )
        match, team = await self.access.load(rec["match_id"])
        if not before or now - ensure_utc(before) > timedelta(hours=1):
            managers = [m for m in {rec["captain_id"], *((team or {}).get("admin_ids") or [])} if m != user.id]
            how = f" by {METHOD_LABEL.get(str(method), str(method))}" if method else ""
            await self.c.notifications.notify(
                managers,
                NotificationType.PAYMENT_CLAIMED,
                f"{user.full_name} says they paid {rupees(rec['amount_paise'] - rec.get('credited_paise', 0))}",
                f"{match.get('title', 'Match')}{how}. Tap to check and mark it paid."
                + (f" Note: {note}" if note else ""),
                {
                    "settlement_id": settlement_id,
                    "match_id": rec["match_id"],
                    "ledger": str(rec["match_id"]),
                    "player_id": user.id,
                },
            )
        return await self._out(await self.records.find_one({"_id": rec["_id"]}) or rec)

    # ------------------------------------------------------------ dashboards
    async def captain_dashboard(self, user: CurrentUser, settlement_id: ObjectId) -> CaptainDashboardOut:
        st = await self.c.mongo["settlements"].find_one({"_id": settlement_id})
        if not st:
            raise NotFound("Settlement not found")
        match, team = await self.access.load(st["match_id"])
        manager = can_manage_match(match, team, user.id)
        q: dict[str, Any] = {"settlement_id": settlement_id}
        if not manager:
            # A player gets their own fee only: never what the others owe or have paid.
            q["player_id"] = user.id
            if not await self.records.count_documents(q, limit=1):
                raise Forbidden("Only match participants can view payments", code="FEES_PRIVATE")
        recs = [r async for r in self.records.find(q)]
        cache: dict[Any, Any] = {("settlements", settlement_id): st}
        outs = [await self._out(r, cache, viewer=user.id) for r in recs]
        collected = sum(r["amount_paise"] if r["status"] == P.PAID else r.get("credited_paise", 0) for r in recs)
        owed = sum(r["amount_paise"] for r in recs if r["status"] not in (P.EXEMPTED, P.CARRIED))
        summary = None
        if manager:
            last = st.get("reminded_all_at")
            wait = ensure_utc(last) + REMIND_ALL_COOLDOWN if last else None
            summary = FeeSummaryOut(
                **money.summarise(
                    recs, int(st["total_expenses_paise"]), int(st.get("rounding_adjustment_paise", 0)), user.id
                ),
                remind_next_at=wait if wait and wait > utcnow() else None,
            )
        return CaptainDashboardOut(
            settlement=await self.settlements.get_out(settlement_id, None if manager else user.id),
            viewer_is_manager=manager,
            summary=summary,
            total_paise=st["total_expenses_paise"],
            eligible_players=st["eligible_players"],
            individual_contribution_paise=st["individual_contribution_paise"],
            collected_paise=collected,
            outstanding_paise=max(0, owed - collected),
            exempted_count=sum(1 for r in recs if r["status"] == P.EXEMPTED),
            disputed_count=sum(1 for r in recs if r["status"] == P.DISPUTED),
            records=outs,
        )

    async def _my_records(self, user: CurrentUser) -> list[dict[str, Any]]:
        """Fee records from published settlements only; a draft a captain is still editing isn't a bill yet."""
        current = [
            s["_id"]
            async for s in self.c.mongo["settlements"].find(
                {"settlement_status": SettlementStatus.PUBLISHED.value, "lines.player_id": user.id}, {"_id": 1}
            )
        ]
        q: dict[str, Any] = {"player_id": user.id, "settlement_id": {"$in": current}}
        return [r async for r in self.records.find(q).sort("updated_at", -1)]

    async def spend(self, user: CurrentUser, year: int | None, month: int | None) -> SpendOut:
        if month is not None and year is None:
            raise BusinessRuleViolation("Pick a year to filter by month", code="SPEND_MONTH_NEEDS_YEAR")
        cache: dict[Any, Any] = {}
        teams: dict[ObjectId, TeamSpendOut] = {}
        months: dict[str, dict[ObjectId, int]] = {}
        years: set[int] = set()
        matches = 0
        for r in await self._my_records(user):
            fixture = await self._fixture(cache, r)
            when = ensure_utc(fixture.get("start_at", r["updated_at"])).astimezone(IST)
            years.add(when.year)
            t = teams.get(r["team_id"])
            if t is None:
                team = await self._ref(cache, "teams", r["team_id"])
                t = teams[r["team_id"]] = TeamSpendOut(
                    team_id=str(r["team_id"]),
                    team_name=team.get("team_name", "Team"),
                    paid_paise=0,
                    owed_paise=0,
                    matches=0,
                )
            if r["status"] in (P.PENDING, P.DISPUTED):
                t.owed_paise += max(0, r["amount_paise"] - r.get("credited_paise", 0))
            if (year is not None and when.year != year) or (month is not None and when.month != month):
                continue
            if r["status"] != P.EXEMPTED:
                t.matches += 1
                matches += 1
            if r["status"] == P.PAID:
                t.paid_paise += r["amount_paise"]
                bucket = months.setdefault(when.strftime("%Y-%m"), {})
                bucket[r["team_id"]] = bucket.get(r["team_id"], 0) + r["amount_paise"]
        ranked = sorted(teams.values(), key=lambda t: (-t.paid_paise, -t.owed_paise, t.team_name))
        return SpendOut(
            year=year,
            month=month,
            years=sorted(years, reverse=True),
            paid_paise=sum(t.paid_paise for t in ranked),
            owed_paise=sum(t.owed_paise for t in ranked),
            matches=matches,
            teams=ranked,
            months=[
                MonthSpendOut(
                    month=m,
                    paid_paise=sum(by.values()),
                    by_team=[MonthTeamSpendOut(team_id=str(k), paid_paise=v) for k, v in by.items()],
                )
                for m, by in sorted(months.items())
            ],
        )

    async def player_dashboard(self, user: CurrentUser, status: P | None) -> PlayerDashboardOut:
        all_recs = await self._my_records(user)
        shown = [r for r in all_recs if status is None or r["status"] == status.value]
        cache: dict[Any, Any] = {}
        return PlayerDashboardOut(
            outstanding_paise=sum(
                r["amount_paise"] - r.get("credited_paise", 0)
                for r in all_recs
                if r["status"] in (P.PENDING, P.DISPUTED)
            ),
            paid_paise=sum(r["amount_paise"] for r in all_recs if r["status"] == P.PAID),
            pending_count=sum(1 for r in all_recs if r["status"] == P.PENDING),
            disputed_count=sum(1 for r in all_recs if r["status"] == P.DISPUTED),
            exempted_count=sum(1 for r in all_recs if r["status"] == P.EXEMPTED),
            records=[await self._out(r, cache) for r in shown],
        )

    async def _ref(self, cache: dict[Any, Any], col: str, _id: ObjectId) -> dict[str, Any]:
        key = (col, _id)
        if key not in cache:
            cache[key] = await self.c.mongo[col].find_one({"_id": _id}) or {"_id": _id}
        return dict(cache[key])

    async def _fixture(self, cache: dict[Any, Any], r: dict[str, Any]) -> dict[str, Any]:
        match = await self._ref(cache, "matches", r["match_id"])
        if "title" not in match:  # team-vs-team fee side
            match = await self._ref(cache, "fee_sides", r["match_id"])
        return match

    async def _out(
        self, r: dict[str, Any], cache: dict[Any, Any] | None = None, viewer: ObjectId | None = None
    ) -> PaymentRecordOut:
        cache = cache if cache is not None else {}

        async def get(col: str, _id: ObjectId) -> dict[str, Any]:
            return await self._ref(cache, col, _id)

        match = await self._fixture(cache, r)
        team = await get("teams", r["team_id"])
        player = await get("users", r["player_id"])
        captain = await get("users", r["captain_id"])
        credited = r.get("credited_paise", 0)
        balance = 0 if r["status"] in (P.PAID, P.EXEMPTED, P.CARRIED) else max(0, r["amount_paise"] - credited)
        match_part, earlier_part = money.split_amount(r)
        carried: list[CarriedDueOut] = []
        if r.get("carried_paise"):
            st = await get("settlements", r["settlement_id"])
            line: dict[str, Any] = next((x for x in st.get("lines", []) if x["player_id"] == r["player_id"]), {})
            carried = [SettlementService._due_out(i) for i in line.get("carried", [])]
        moved_to = None
        if r["status"] == P.CARRIED and r.get("carried_to_match_id"):
            moved_to = (await self._fixture(cache, {"match_id": r["carried_to_match_id"]})).get("title", "Match")
        return PaymentRecordOut(
            id=str(r["_id"]),
            settlement_id=str(r["settlement_id"]),
            match_id=str(r["match_id"]),
            match_title=match.get("title", "Match"),
            match_start_at=match.get("start_at", r["updated_at"]),
            team_id=str(r["team_id"]),
            team_name=team.get("team_name", "Team"),
            player=public_user({"full_name": r.get("player_name") or "Player", **player}),
            player_is_guest=bool(r.get("is_guest")),
            captain=public_user({"full_name": "Captain", **captain}),
            amount_paise=r["amount_paise"],
            credited_paise=credited,
            balance_paise=balance,
            status=r["status"],
            method=r.get("method"),
            remarks=r.get("remarks"),
            dispute_reason=(r.get("dispute") or {}).get("reason") if r["status"] == P.DISPUTED else None,
            carried_paise=r.get("carried_paise", 0),
            carried_to_match_title=moved_to,
            prior_paise=r.get("prior_paise", 0),
            prior_note=r.get("prior_note"),
            paid_claim_at=(r.get("paid_claim") or {}).get("at") if r["status"] in (P.PENDING, P.DISPUTED) else None,
            paid_claim_method=(r.get("paid_claim") or {}).get("method")
            if r["status"] in (P.PENDING, P.DISPUTED)
            else None,
            share_paise=match_part,
            earlier_paise=earlier_part,
            received_paise=money.received(r),
            overpaid_paise=int(r.get("overpaid_paise", 0)),
            carried=carried,
            receipts=[
                ReceiptOut(
                    id=x["id"],
                    amount_paise=x["amount_paise"],
                    method=x.get("method"),
                    note=x.get("note"),
                    at=x["at"],
                    full=bool(x.get("full")),
                    taken_back_at=x.get("taken_back_at"),
                    taken_back_reason=x.get("taken_back_reason"),
                )
                for x in r.get("receipts") or []
            ],
            remindable=money.remindable(r, viewer),
            updated_by=str(r["updated_by"]) if r.get("updated_by") else None,
            updated_at=r["updated_at"],
            history=[
                StatusChange(
                    from_status=h.get("from"),
                    to_status=h["to"],
                    by=str(h["by"]) if h.get("by") else None,
                    at=h["at"],
                    reason=h.get("reason"),
                )
                for h in r.get("status_history", [])
            ],
        )

    # ------------------------------------------------------------ discussions
    async def _record_by_id(self, user: CurrentUser, record_id: ObjectId) -> dict[str, Any]:
        r = await self.records.find_one({"_id": record_id})
        if not r or (r["player_id"] != user.id and not await self._is_manager(r, user)):
            raise NotFound("Payment record not found")
        return r

    async def add_discussion(self, user: CurrentUser, record_id: ObjectId, message: str) -> DiscussionOut:
        r = await self._record_by_id(user, record_id)
        now = utcnow()
        res = await self.c.mongo["payment_discussions"].insert_one(
            {
                "payment_record_id": record_id,
                "settlement_id": r["settlement_id"],
                "author_id": user.id,
                "message": message,
                "created_at": now,
            }
        )
        other = r["captain_id"] if user.id == r["player_id"] else r["player_id"]
        await self.c.notifications.notify(
            [other],
            NotificationType.FEE_DISCUSSION,
            f"Fee message from {user.full_name}",
            message[:140],
            {"settlement_id": r["settlement_id"], "payment_record_id": record_id},
        )
        return DiscussionOut(id=str(res.inserted_id), author=public_user(user.doc), message=message, created_at=now)

    async def list_discussion(self, user: CurrentUser, record_id: ObjectId) -> list[DiscussionOut]:
        await self._record_by_id(user, record_id)
        rows = [
            d
            async for d in self.c.mongo["payment_discussions"]
            .find({"payment_record_id": record_id})
            .sort("created_at", 1)
        ]
        users = {
            u["_id"]: u
            async for u in self.c.mongo["users"].find({"_id": {"$in": list({d["author_id"] for d in rows})}})
        }
        return [
            DiscussionOut(
                id=str(d["_id"]),
                author=public_user(users.get(d["author_id"], {"_id": d["author_id"], "full_name": "Player"})),
                message=d["message"],
                created_at=d["created_at"],
            )
            for d in rows
        ]

    # ------------------------------------------------------------ captain home
    async def fees_to_collect(self, user: CurrentUser, days: int = 30) -> list[FeeDueOut]:
        """Matches the user manages that have finished in the last ``days`` days and whose fee is not settled:
        not split yet, split but not shared, or shared with money still outstanding. Most recent first."""
        now = utcnow()
        teams = [
            t["_id"]
            async for t in self.c.mongo["teams"].find(
                {"$or": [{"captain_id": user.id}, {"admin_ids": user.id}]}, {"_id": 1}
            )
        ]
        q = {
            "$or": [{"captain_id": user.id}, {"team_id": {"$in": teams}}],
            "match_status": {"$nin": [MatchStatus.CANCELLED.value, MatchStatus.DRAFT.value]},
            "start_at": {"$gte": now - timedelta(days=days)},
            "$and": [{"$or": [{"end_at": {"$lt": now}}, {"match_status": MatchStatus.COMPLETED.value}]}],
        }
        out: list[FeeDueOut] = []
        async for m in self.c.mongo["matches"].find(q).sort("start_at", -1).limit(20):
            sts = self.c.mongo["settlements"]
            pub = await sts.find_one({"match_id": m["_id"], "settlement_status": SettlementStatus.PUBLISHED.value})
            draft = await sts.find_one({"match_id": m["_id"], "settlement_status": SettlementStatus.DRAFT.value})
            squad = await self.c.mongo["match_rosters"].count_documents({"match_id": m["_id"], "is_active": True})
            collected = outstanding = pending = paid = 0
            if pub:
                recs = [r async for r in self.records.find({"settlement_id": pub["_id"]})]
                collected = sum(
                    r["amount_paise"] if r["status"] == P.PAID else r.get("credited_paise", 0) for r in recs
                )
                owed = sum(r["amount_paise"] for r in recs if r["status"] not in (P.EXEMPTED, P.CARRIED))
                outstanding = max(0, owed - collected)
                pending = sum(1 for r in recs if r["status"] in (P.PENDING, P.DISPUTED))
                paid = sum(1 for r in recs if r["status"] == P.PAID)
                if not outstanding:
                    continue  # all settled
                stage, total = "collecting", int(pub["total_expenses_paise"])
            else:
                stage = "draft" if draft else "not_split"
                total = sum(
                    [
                        e["amount_paise"]
                        async for e in self.c.mongo["expenses"].find({"match_id": m["_id"], "deleted_at": None})
                    ]
                )
            out.append(
                FeeDueOut(
                    match_id=str(m["_id"]),
                    settlement_id=str(pub["_id"]) if pub else str(draft["_id"]) if draft else None,
                    title=m.get("title", "Match"),
                    start_at=m["start_at"],
                    venue_name=(m.get("venue") or {}).get("name"),
                    squad_size=squad,
                    stage=stage,
                    total_paise=total,
                    collected_paise=collected,
                    outstanding_paise=outstanding,
                    pending_count=pending,
                    paid_count=paid,
                )
            )
            if len(out) == 5:
                break
        return out

    # ------------------------------------------------------------ sharing
    async def share_summary(self, user: CurrentUser, settlement_id: ObjectId) -> ShareOut:
        """The split as one WhatsApp-ready message. Captains can share a draft too (to agree it in the group
        before publishing); players only ever see a published split."""
        doc = await self.c.mongo["settlements"].find_one({"_id": settlement_id})
        if not doc:
            raise NotFound("Settlement not found")
        match, team = await self.access.load(doc["match_id"])
        manager = can_manage_match(match, team, user.id)
        if not manager:
            # The group message lists what everyone owes: it is the captain's to share, not a player's to fetch.
            if doc["settlement_status"] == SettlementStatus.DRAFT:
                raise NotFound("Settlement not found")
            raise Forbidden("Only the captain can open the group message", code="FEES_PRIVATE")
        statuses: dict[str, str] = {}
        if doc["settlement_status"] != SettlementStatus.DRAFT:
            dash = await self.captain_dashboard(user, settlement_id)  # also enforces who may see it
            statuses = {r.player.id: r.status.value for r in dash.records}
        st = await self.settlements.get_out(settlement_id)
        venue = (match.get("venue") or {}).get("name")
        when = match_when(match["start_at"], match.get("timezone", "Asia/Kolkata")) if match.get("start_at") else None
        base = (self.c.settings.app_base_url or self.c.settings.web_base_url).rstrip("/")
        text = compose(
            FeeMessage(
                title=match.get("title", "Match"),
                team=(team or {}).get("team_name"),
                when=when,
                venue=venue,
                expenses=[(e.label, e.amount_paise) for e in st.expenses],
                total_paise=st.total_expenses_paise,
                per_head_paise=st.individual_contribution_paise,
                payers=st.eligible_players,
                rounding_paise=st.rounding_adjustment_paise,
                lines=[
                    FeeLine(
                        name=line.player.full_name,
                        amount_paise=line.amount_paise,
                        eligible=line.eligible,
                        status=statuses.get(line.player.id),
                        guest=line.guest,
                        carried_paise=line.carried_paise,
                        share=line.share_paise,
                        prior_paise=line.prior_paise,
                        prior_note=line.prior_note,
                        carried_from=[
                            c.match_title + (f" ({_short_day(c.match_start_at)})" if c.match_start_at else "")
                            for c in line.carried
                        ],
                    )
                    for line in st.lines
                ],
                instructions=st.payment_instructions,
                upi_id=st.upi_id,
                revised=bool(st.revises_settlement_id),
                revised_reason=st.revision_reason,
                link=f"{base}/fee?ledger={st.match_id}",
                others=[OtherDue(name=o.name, amount_paise=o.amount_paise, note=o.note) for o in st.other_dues],
            )
        )
        return ShareOut(text=text, whatsapp_url=f"https://wa.me/?text={quote(text)}")

    async def unpaid_summary(self, user: CurrentUser, settlement_id: ObjectId) -> ShareOut:
        """Only the players who have not paid yet, as one plain WhatsApp-ready message for the team group.
        Captain only, and only for fees already shared with players: a draft has nobody "unpaid" yet."""
        doc = await self.c.mongo["settlements"].find_one({"_id": settlement_id})
        if not doc:
            raise NotFound("Settlement not found")
        match, team = await self.access.load(doc["match_id"])
        if not can_manage_match(match, team, user.id):
            if doc["settlement_status"] == SettlementStatus.DRAFT:
                raise NotFound("Settlement not found")
            raise Forbidden("Only the captain can open the group message", code="FEES_PRIVATE")
        if doc["settlement_status"] != SettlementStatus.PUBLISHED:
            raise Conflict("Share the fees with players first", code="FEES_NOT_SHARED")
        dash = await self.captain_dashboard(user, settlement_id)
        owing = [r for r in dash.records if r.balance_paise > 0 and r.status in (P.PENDING, P.DISPUTED)]
        if not owing:
            raise Conflict("Everyone has paid", code="NOTHING_UNPAID")
        when = match_when(match["start_at"], match.get("timezone", "Asia/Kolkata")) if match.get("start_at") else None
        text = compose_unpaid(
            UnpaidMessage(
                title=match.get("title", "Match"),
                when=when,
                lines=[
                    UnpaidLine(
                        name=r.player.full_name,
                        balance_paise=r.balance_paise,
                        received_paise=max(0, r.amount_paise - r.balance_paise),
                        says_paid=r.paid_claim_at is not None,
                    )
                    for r in owing
                ],
                upi_id=dash.settlement.upi_id,
            )
        )
        return ShareOut(text=text, whatsapp_url=f"https://wa.me/?text={quote(text)}")

    async def _reminder_text(
        self, st: dict[str, Any], rec: dict[str, Any], match: dict[str, Any], name: str
    ) -> tuple[str, str, str | None]:
        """Personal reminder: (WhatsApp text, amount, UPI ID)."""
        amount = rupees(rec["amount_paise"] - rec.get("credited_paise", 0))
        upi = st.get("upi_id") or await self.settlements.captain_upi(st.get("captain_id") or rec["captain_id"])
        first = name.split(" ")[0] if name else ""
        base = (self.c.settings.app_base_url or self.c.settings.web_base_url).rstrip("/")
        lines = [
            f"Hi {first} 👋" if first else "Hi 👋",
            f"Friendly reminder: your match fee of *{amount}* for *{match.get('title', 'our match')}* is pending.",
        ]
        carried, prior = rec.get("carried_paise", 0), rec.get("prior_paise", 0)
        if carried or prior:
            share = rupees(max(0, rec["amount_paise"] - carried - prior))
            parts = [f"{share} for this match"]
            if carried:
                parts.append(f"+ {rupees(carried)} unpaid from earlier matches")
            if prior > 0:
                parts.append(f"+ {rupees(prior)} {(rec.get('prior_note') or 'previous dues').lower()}")
            if prior < 0:
                parts.append(f"- {rupees(-prior)} paid in advance")
            lines.append(f"_That's {' '.join(parts)}._")
        if rec.get("credited_paise"):
            lines.append(f"_Received so far: {rupees(rec['credited_paise'])} of {rupees(rec['amount_paise'])}._")
        if upi:
            lines += ["", f"💳 UPI ID: *{upi}*"]
        if st.get("payment_instructions"):
            lines.append(st["payment_instructions"])
        lines += ["", "Reply *paid* once done. Thanks! 🏏", f"{base}/fee?ledger={rec['match_id']}"]
        return "\n".join(lines), amount, upi

    async def remind_all(self, user: CurrentUser, settlement_id: ObjectId) -> RemindAllOut:
        """One tap: every unpaid player on OneShort gets their own reminder (amount + UPI ID) in the app, as a push
        and on WhatsApp. Guests have no account, so they're listed for the captain to message. At most once an hour
        per split, so nobody gets spammed."""
        st = await self._ensure_current(settlement_id)
        match, team = await self.access.load(st["match_id"])
        if not can_manage_match(match, team, user.id):
            raise Forbidden("Only the captain or a team admin can send reminders", code="NOT_MATCH_MANAGER")
        now = utcnow()
        last = st.get("reminded_all_at")
        if last and now - ensure_utc(last) < REMIND_ALL_COOLDOWN:
            wait = math.ceil((REMIND_ALL_COOLDOWN - (now - ensure_utc(last))).total_seconds() / 60)
            raise BusinessRuleViolation(
                f"Everyone was just reminded. You can remind them again in {wait} min.", code="REMIND_COOLDOWN"
            )
        claimed = await self.c.mongo["settlements"].update_one(
            {"_id": settlement_id, "reminded_all_at": last}, {"$set": {"reminded_all_at": now}}
        )
        if not claimed.modified_count:
            raise BusinessRuleViolation("Reminders were just sent", code="REMIND_COOLDOWN")
        pending = [r async for r in self.records.find({"settlement_id": settlement_id, "status": P.PENDING.value})]
        # Someone who said they paid is waiting for the captain, not the other way round: no reminder for them.
        waiting = sum(1 for r in pending if money.balance(r) > 0 and r.get("paid_claim"))
        unpaid = [r for r in pending if money.balance(r) > 0 and not r.get("paid_claim")]
        people = {
            u["_id"]: u
            async for u in self.c.mongo["users"].find(
                {"_id": {"$in": [r["player_id"] for r in unpaid]}, "account_status": {"$ne": "deleted"}},
                {"full_name": 1},
            )
        }
        reminded, guests = 0, []
        for rec in unpaid:
            u = people.get(rec["player_id"])
            if not u:
                guests.append(rec.get("player_name") or "Guest")
                continue
            if rec["player_id"] == user.id:
                continue  # the captain doesn't remind themselves
            _text, amount, upi = await self._reminder_text(st, rec, match, u.get("full_name", ""))
            first = (u.get("full_name") or "").split(" ")[0]
            await self.c.notifications.notify(
                [rec["player_id"]],
                NotificationType.PAYMENT_REMINDER,
                f"Match fee pending: {match.get('title', 'Match')}",
                f"Hi {first}, your {amount} is pending."
                + (f" Pay to UPI ID {upi}." if upi else "")
                + " Reply paid once done.",
                {"settlement_id": settlement_id, "match_id": rec["match_id"]},
            )
            reminded += 1
        await self.c.audit.log(
            actor_id=user.id,
            action="payment.reminded_all",
            entity_type="settlement",
            entity_id=settlement_id,
            previous_value=None,
            new_value={"reminded": reminded, "guests": len(guests), "waiting": waiting},
            request_id=user.request_id,
        )
        return RemindAllOut(
            reminded=reminded, guests=guests, waiting=waiting, next_allowed_at=now + REMIND_ALL_COOLDOWN
        )

    async def reminder_preview(self, user: CurrentUser, settlement_id: ObjectId, player_id: ObjectId) -> ShareOut:
        """The personal WhatsApp message for one player, to read before sending. Sends nothing."""
        rec = await self._record(settlement_id, player_id)
        if not await self._is_manager(rec, user):
            raise Forbidden("Only the captain or a team admin can send reminders", code="NOT_MATCH_MANAGER")
        st = await self.c.mongo["settlements"].find_one({"_id": settlement_id}) or {}
        match, _ = await self.access.load(rec["match_id"])
        player = await self.c.mongo["users"].find_one({"_id": player_id}) or {}
        text, _amount, _upi = await self._reminder_text(
            st, rec, match, player.get("full_name") or rec.get("player_name") or ""
        )
        phone = (player.get("mobile_number") or "").lstrip("+")
        return ShareOut(
            text=text,
            whatsapp_url=f"https://wa.me/{phone}?text={quote(text)}" if phone else f"https://wa.me/?text={quote(text)}",
        )

    async def remind(self, user: CurrentUser, settlement_id: ObjectId, player_id: ObjectId) -> ShareOut:
        rec = await self._record(settlement_id, player_id)
        if not await self._is_manager(rec, user):
            raise Forbidden("Only the captain or a team admin can send reminders", code="NOT_MATCH_MANAGER")
        if rec["status"] != P.PENDING or money.balance(rec) <= 0:
            raise BusinessRuleViolation("Only pending payments need reminders", code="NOT_PENDING")
        st = await self.c.mongo["settlements"].find_one({"_id": settlement_id}) or {}
        match, _ = await self.access.load(rec["match_id"])
        player = await self.c.mongo["users"].find_one({"_id": player_id}) or {}
        text, amount, upi = await self._reminder_text(
            st, rec, match, player.get("full_name") or rec.get("player_name") or ""
        )
        await self.c.notifications.notify(
            [player_id],
            NotificationType.PAYMENT_REMINDER,
            "Payment reminder",
            f"{amount} pending for {match.get('title', 'the match')}." + (f" UPI ID: {upi}" if upi else ""),
            {"settlement_id": settlement_id, "match_id": rec["match_id"]},
        )
        phone = (player.get("mobile_number") or "").lstrip("+")
        url = f"https://wa.me/{phone}?text={quote(text)}" if phone else f"https://wa.me/?text={quote(text)}"
        return ShareOut(text=text, whatsapp_url=url)
