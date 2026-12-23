"""A signed-in player adds a mobile (WhatsApp) number to their account and proves it with a texted code.

POST /auth/phone/start   {mobile_number}  → a 6-digit code goes to that number
POST /auth/phone/confirm {code}           → the number is saved on the account as verified

- The number is saved only after the code is entered, so nothing unproven is ever attached to an account and
  no WhatsApp update goes to a number its owner has not confirmed.
- The code travels by WhatsApp when a real WhatsApp sender with a code template is set up, otherwise by SMS.
  With neither, the feature is off (``phone_channel`` returns None) unless PHONE_CONFIRM_TEST_MODE is on for a
  test site, where the code is shown on screen. Production never shows a code.
- The reply to "start" is the same whether or not the number already belongs to someone; that is only reported
  after the code proves who holds the phone. A number that another account merely typed in (never proven) moves
  to the person who proves it.
- "message" channel: with a Meta sender but no code template, the player proves the number the other way
  round, by sending a short code from the app to OneShort's WhatsApp number (see the end of this file).
- Limits: the per-number cooldown, hourly cap and paid-send budgets of every other code, plus a per-account
  hourly and daily cap so one account cannot text codes to many numbers.
"""

import re
import secrets
from datetime import timedelta
from typing import Any, Literal
from urllib.parse import quote

from pymongo.errors import DuplicateKeyError

from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.exceptions import AppError, Conflict, RateLimited, Unauthorized
from app.modules.auth.schemas import PhoneCodeOut, PhoneMessageOut, PhoneMessageStatusOut
from app.modules.auth.service import AuthService
from app.modules.notifications.service import UNPROVEN_SIGNUPS

PURPOSE: Literal["verify_phone"] = "verify_phone"
PhoneChannel = Literal["whatsapp", "sms", "message", "test"]


def phone_channel(c: Container) -> PhoneChannel | None:
    """How a confirmation code can reach a phone right now; None when nothing can deliver one."""
    s = c.settings
    if c.whatsapp.configured and (
        (s.whatsapp_provider == "meta" and s.whatsapp_meta_otp_template)
        or (s.whatsapp_provider == "twilio" and s.twilio_content_otp_sid)
    ):
        return "whatsapp"
    if not c.otp_sender.exposes_code:
        return "sms"
    if (
        c.whatsapp.configured
        and s.whatsapp_provider == "meta"
        and s.whatsapp_meta_app_secret  # inbound messages are trusted only when Meta's signature can be checked
        and s.whatsapp_meta_display_number
    ):
        return "message"
    if s.phone_confirm_test_mode and s.app_env != "production":
        return "test"
    return None


_CODE_MESSAGES = {
    "OTP_INVALID": "Incorrect code. Check it and try again.",
    "OTP_EXPIRED": "Code expired or not requested. Send a new one.",
    "OTP_LOCKED": "Too many incorrect attempts. Send a new code.",
}


def _bad_code(message: str, code: str) -> AppError:
    """A wrong code is a mistake in a form, not a failed sign-in: 422, so the app keeps the player signed in."""
    return AppError(message, code=code, status_code=422)


async def start_phone_confirm(c: Container, user: Any, mobile: str, ip: str | None) -> PhoneCodeOut:
    channel = phone_channel(c)
    if channel is None:
        raise AppError(
            "Confirming a number by text isn't switched on yet.", code="PHONE_CONFIRM_UNAVAILABLE", status_code=422
        )
    if user.doc.get("mobile_number") == mobile and user.doc.get("mobile_verified"):
        raise Conflict("This number is already confirmed on your account.", code="PHONE_ALREADY_VERIFIED")
    s, otps, now = c.settings, c.mongo["otp_codes"], utcnow()
    mine = {"kind": "phone_add_log", "user_id": user.id}
    if (
        await otps.count_documents({**mine, "created_at": {"$gte": now - timedelta(hours=1)}})
        >= s.otp_max_sends_per_hour
        or await otps.count_documents({**mine, "created_at": {"$gte": now - timedelta(hours=24)}})
        >= s.otp_max_sends_per_day
    ):
        raise RateLimited("Too many codes requested. Please try again later.", code="OTP_RATE_LIMITED")
    sent = await AuthService(c)._issue_otp(  # noqa: SLF001 - same limits, storage and delivery as every code
        mobile, PURPOSE, "whatsapp" if channel == "whatsapp" else "sms", ip, expose_test=channel == "test"
    )
    # Tie the code to this account: only the person who asked for it can use it.
    await otps.update_one({"kind": "code", "mobile_number": mobile, "purpose": PURPOSE}, {"$set": {"user_id": user.id}})
    await otps.insert_one({**mine, "created_at": now, "expires_at": now + timedelta(hours=24)})
    return PhoneCodeOut(
        sent=True,
        expires_in=sent.expires_in,
        resend_after=sent.resend_after,
        channel=channel,
        number_last4=mobile[-4:],
        dev_otp=sent.dev_otp if channel == "test" else None,
    )


async def finish_phone_confirm(c: Container, user: Any, code: str) -> dict[str, Any]:
    otps, now = c.mongo["otp_codes"], utcnow()
    pending = await otps.find_one(
        {"kind": "code", "purpose": PURPOSE, "user_id": user.id, "expires_at": {"$gt": now}},
        sort=[("created_at", -1)],
    )
    if not pending:
        raise _bad_code("Code expired or not requested. Send a new one.", "OTP_EXPIRED")
    mobile = pending["mobile_number"]
    try:
        await AuthService(c)._consume_otp(mobile, PURPOSE, code)  # noqa: SLF001
    except Unauthorized as exc:
        raise _bad_code(_CODE_MESSAGES.get(exc.code, exc.message), exc.code) from exc

    updated = await _attach_verified(c, user.id, mobile)
    if updated is None:
        raise _bad_code("Code expired or not requested. Send a new one.", "OTP_EXPIRED")
    return updated


async def _attach_verified(c: Container, user_id: Any, mobile: str) -> dict[str, Any] | None:
    """Save a proven number on the account. Raises Conflict when another account has proved it already."""
    users, now = c.mongo["users"], utcnow()
    other = await users.find_one({"mobile_number": mobile, "_id": {"$ne": user_id}})
    if other:
        typed_only = not other.get("mobile_verified") and other.get("verified_via") in UNPROVEN_SIGNUPS
        if not typed_only:
            raise Conflict(
                "This number is already on another OneShort account. Sign in to that account instead.",
                code="PHONE_TAKEN",
            )
        # The other account only typed this number in and never proved it: it moves to the person who did.
        await users.update_one(
            {"_id": other["_id"], "mobile_number": mobile, "mobile_verified": {"$ne": True}},
            {"$set": {"mobile_number": None, "updated_at": now}},
        )
        await c.audit.log(
            actor_id=user_id, action="user.unproven_phone_released", entity_type="user", entity_id=other["_id"]
        )
    try:
        updated = await users.find_one_and_update(
            {"_id": user_id},
            {"$set": {"mobile_number": mobile, "mobile_verified": True, "phone_verified_at": now, "updated_at": now}},
            return_document=True,
        )
    except DuplicateKeyError as exc:
        raise Conflict(
            "This number is already on another OneShort account. Sign in to that account instead.", code="PHONE_TAKEN"
        ) from exc
    if updated is None:
        return None
    await c.audit.log(actor_id=user_id, action="user.phone_verified", entity_type="user", entity_id=user_id)
    return updated


# ------------------------------------------------------------------ confirm by sending us a WhatsApp message
# No code is texted. The player gets a short code in the app and sends it to OneShort's WhatsApp number; Meta's
# signed webhook tells us which phone it came from, and that phone number is saved as proven.
_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # no 0/O/1/I
_MESSAGE_TTL = timedelta(minutes=15)
_CODE_IN_TEXT = re.compile(r"\bOS[-\s]?([2-9A-HJ-NP-Z]{6})\b", re.IGNORECASE)


async def start_message_confirm(c: Container, user: Any) -> PhoneMessageOut:
    if phone_channel(c) != "message":
        raise AppError(
            "Confirming a number by WhatsApp message isn't switched on.",
            code="PHONE_CONFIRM_UNAVAILABLE",
            status_code=422,
        )
    s, otps, now = c.settings, c.mongo["otp_codes"], utcnow()
    mine = {"kind": "phone_add_log", "user_id": user.id}
    if (
        await otps.count_documents({**mine, "created_at": {"$gte": now - timedelta(hours=1)}})
        >= s.otp_max_sends_per_hour
        or await otps.count_documents({**mine, "created_at": {"$gte": now - timedelta(hours=24)}})
        >= s.otp_max_sends_per_day
    ):
        raise RateLimited("Too many tries. Please try again later.", code="OTP_RATE_LIMITED")
    code = "".join(secrets.choice(_ALPHABET) for _ in range(6))
    await otps.delete_many({"kind": "phone_message", "user_id": user.id})  # one live code per account
    await otps.insert_one(
        {
            "kind": "phone_message",
            "code": code,
            "user_id": user.id,
            "state": "waiting",
            "created_at": now,
            "expires_at": now + _MESSAGE_TTL,
        }
    )
    await otps.insert_one({**mine, "created_at": now, "expires_at": now + timedelta(hours=24)})
    text = f"Confirm my OneShort number. Code: OS-{code}"
    return PhoneMessageOut(
        code=f"OS-{code}",
        link=f"https://wa.me/{s.whatsapp_meta_display_number}?text={quote(text)}",
        expires_in=int(_MESSAGE_TTL.total_seconds()),
    )


async def message_confirm_status(c: Container, user: Any) -> PhoneMessageStatusOut:
    doc = await c.mongo["otp_codes"].find_one({"kind": "phone_message", "user_id": user.id})
    if not doc:
        return PhoneMessageStatusOut(state="none")
    state = doc.get("state", "waiting")
    if state == "waiting" and ensure_utc(doc["expires_at"]) <= utcnow():
        state = "expired"
    return PhoneMessageStatusOut(state=state, number_last4=doc.get("number_last4"))


async def confirm_from_message(c: Container, from_digits: str, text: str) -> str | None:
    """An inbound WhatsApp message (already signature-checked) that may carry a confirmation code.
    Returns the reply to send back to that phone, or None when the message is not about confirming a number."""
    found = _CODE_IN_TEXT.search(text or "")
    digits = re.sub(r"\D", "", from_digits or "")
    if not found or not 8 <= len(digits) <= 15:
        return None
    otps, now = c.mongo["otp_codes"], utcnow()
    doc = await otps.find_one_and_update(  # claim it: a code works once
        {"kind": "phone_message", "code": found.group(1).upper(), "state": "waiting", "expires_at": {"$gt": now}},
        {"$set": {"state": "claimed", "number_last4": digits[-4:]}},
    )
    if not doc:
        return "That code has expired or was already used. Open OneShort and tap Confirm on WhatsApp again."
    try:
        updated = await _attach_verified(c, doc["user_id"], f"+{digits}")
    except Conflict:
        await otps.update_one({"_id": doc["_id"]}, {"$set": {"state": "taken"}})
        return "This number is already on another OneShort account. Sign in to that account instead."
    if updated is None:
        await otps.update_one({"_id": doc["_id"]}, {"$set": {"state": "expired"}})
        return None
    # keep the result for the app to read for a few more minutes, then let it expire
    await otps.update_one(
        {"_id": doc["_id"]}, {"$set": {"state": "confirmed", "expires_at": now + timedelta(minutes=30)}}
    )
    return "Your number is confirmed on OneShort. Match reminders and squad updates will come to this chat."
