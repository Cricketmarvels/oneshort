"""Change password while signed in: the current password proves it is really the owner, then the new one
replaces it. This device stays signed in; every other device is signed out, the way a reset does.

Accounts made with Google or a texted code have no password yet: they set one through "Forgot password", which
proves the email or mobile first (a signed-in session alone never sets a first password).
"""

from datetime import timedelta
from typing import Any

from app.common.types import ensure_utc, utcnow
from app.core.container import Container
from app.core.exceptions import AppError, Conflict, RateLimited
from app.core.security import hash_secret, verify_secret

MAX_WRONG = 5
WINDOW = timedelta(minutes=15)


def _form_error(message: str, code: str) -> AppError:
    """A wrong current password is a mistake in a form, not a failed sign-in: 422 keeps the player signed in."""
    return AppError(message, code=code, status_code=422)


async def change_password(c: Container, user: Any, current: str, new: str) -> None:
    users = c.mongo["users"]
    doc = await users.find_one({"_id": user.id}, {"password_hash": 1})
    if not doc or not doc.get("password_hash"):
        raise Conflict(
            "Your account has no password yet. Log out and use “Forgot password” to set one.", code="NO_PASSWORD"
        )
    fails = c.mongo["password_change_failures"]
    now = utcnow()
    rec = await fails.find_one({"_id": user.id})
    fresh = rec is not None and ensure_utc(rec["last_at"]) > now - WINDOW
    if rec is not None and fresh and rec["count"] >= MAX_WRONG:
        raise RateLimited("Too many wrong attempts. Try again in 15 minutes.", code="PASSWORD_CHANGE_LOCKED")
    if not verify_secret(current, doc["password_hash"]):
        count = (rec["count"] if fresh and rec else 0) + 1
        await fails.update_one(
            {"_id": user.id}, {"$set": {"count": count, "last_at": now, "expires_at": now + WINDOW}}, upsert=True
        )
        raise _form_error("Your current password is not right.", "WRONG_PASSWORD")
    if verify_secret(new, doc["password_hash"]):
        raise _form_error("The new password must be different from the current one.", "SAME_PASSWORD")
    await fails.delete_one({"_id": user.id})
    await users.update_one({"_id": user.id}, {"$set": {"password_hash": hash_secret(new), "updated_at": now}})

    # sign out every other device at once; this one keeps its session
    tokens = c.mongo["refresh_tokens"]
    others = [
        f
        for f in await tokens.distinct("family_id", {"user_id": user.id, "revoked_at": None})
        if f != user.session_family
    ]
    if others:
        await tokens.update_many(
            {"user_id": user.id, "family_id": {"$in": others}, "revoked_at": None}, {"$set": {"revoked_at": now}}
        )
        until = now + timedelta(minutes=c.settings.access_token_ttl_minutes, seconds=60)
        for fam in others:
            await c.mongo["revoked_sessions"].update_one({"_id": fam}, {"$set": {"expires_at": until}}, upsert=True)
    await c.audit.log(actor_id=user.id, action="user.password_changed", entity_type="user", entity_id=user.id)
